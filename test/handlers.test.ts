import { ConditionalCheckFailedException, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';
import {
  DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { handler as create } from '../src/handlers/create-workshop';
import { handler as remove } from '../src/handlers/delete-workshop';
import { handler as list } from '../src/handlers/list-workshops';
import { handler as register } from '../src/handlers/register';
import { ADMIN, makeEvent, storedWorkshop, STUDENT, validWorkshop } from './helpers';

const ddbMock = mockClient(DynamoDBDocumentClient);
const ebMock = mockClient(EventBridgeClient);

beforeEach(() => {
  ddbMock.reset();
  ebMock.reset();
  ebMock.on(PutEventsCommand).resolves({ FailedEntryCount: 0, Entries: [] });
});

const body = (res: { body: string }) => JSON.parse(res.body);

describe('POST /workshops', () => {
  it('401 si no hay usuario', async () => {
    const res = await create(makeEvent({ method: 'POST', body: validWorkshop }));
    expect(res.statusCode).toBe(401);
    expect(res.headers?.['Content-Type']).toBe('application/problem+json');
  });

  it('403 si es estudiante', async () => {
    const res = await create(makeEvent({ method: 'POST', body: validWorkshop, claims: STUDENT }));
    expect(res.statusCode).toBe(403);
  });

  it('400 si endAt es anterior a startAt', async () => {
    const res = await create(makeEvent({
      method: 'POST', claims: ADMIN, body: { ...validWorkshop, endAt: '2030-03-10T10:00:00-05:00' },
    }));
    expect(res.statusCode).toBe(400);
    expect(body(res).detail).toContain('endAt');
  });

  it('201: guarda con claves de GSI normalizadas y emite WORKSHOP_CREATED', async () => {
    ddbMock.on(PutCommand).resolves({});
    const res = await create(makeEvent({ method: 'POST', body: validWorkshop, claims: ADMIN }));

    expect(res.statusCode).toBe(201);
    const item = ddbMock.commandCalls(PutCommand)[0].args[0].input.Item!;
    expect(item.PK).toMatch(/^WORKSHOP#/);
    expect(item.GSI1PK).toBe('WORKSHOP#ALL');
    expect(item.GSI1SK).toBe('2030-03-10T20:00:00.000Z'); // convertido a UTC
    expect(item.GSI2PK).toBe('CATEGORY#cloud');           // categoría en minúsculas
    expect(body(res)).not.toHaveProperty('PK');           // no se filtran claves internas
    const entry = ebMock.commandCalls(PutEventsCommand)[0].args[0].input.Entries![0];
    expect(entry.DetailType).toBe('WORKSHOP_CREATED');
  });
});

describe('POST /workshops/{id}/register', () => {
  const event = () => makeEvent({ method: 'POST', pathParameters: { id: 'w1' }, claims: STUDENT });
  const cancelled = (codes: string[]) => new TransactionCanceledException({
    message: 'Transaction cancelled',
    $metadata: {},
    CancellationReasons: codes.map((Code) => ({ Code })),
  });

  beforeEach(() => ddbMock.on(GetCommand).resolves({ Item: storedWorkshop }));

  it('201 la primera vez y emite STUDENT_REGISTERED', async () => {
    ddbMock.on(TransactWriteCommand).resolves({});
    const res = await register(event());
    expect(res.statusCode).toBe(201);
    expect(body(res).status).toBe('registered');
    expect(ebMock.commandCalls(PutEventsCommand)[0].args[0].input.Entries![0].DetailType)
      .toBe('STUDENT_REGISTERED');
  });

  it('idempotente: si ya existe la inscripción devuelve 200 y NO emite evento', async () => {
    ddbMock.on(TransactWriteCommand).rejects(cancelled(['ConditionalCheckFailed', 'None', 'None']));
    const res = await register(event());
    expect(res.statusCode).toBe(200);
    expect(body(res).status).toBe('already_registered');
    expect(ebMock.commandCalls(PutEventsCommand)).toHaveLength(0);
  });

  it('409 si no quedan cupos', async () => {
    ddbMock.on(TransactWriteCommand).rejects(cancelled(['None', 'ConditionalCheckFailed', 'None']));
    const res = await register(event());
    expect(res.statusCode).toBe(409);
  });

  it('409 si el taller está cancelado (sin intentar la transacción)', async () => {
    ddbMock.on(GetCommand).resolves({ Item: { ...storedWorkshop, status: 'cancelled' } });
    const res = await register(event());
    expect(res.statusCode).toBe(409);
    expect(ddbMock.commandCalls(TransactWriteCommand)).toHaveLength(0);
  });

  it('404 si el taller no existe', async () => {
    ddbMock.on(GetCommand).resolves({});
    const res = await register(event());
    expect(res.statusCode).toBe(404);
  });
});

describe('DELETE /workshops/{id}', () => {
  it('204 y emite WORKSHOP_CANCELLED', async () => {
    ddbMock.on(UpdateCommand).resolves({ Attributes: { ...storedWorkshop, status: 'cancelled' } });
    const res = await remove(makeEvent({ method: 'DELETE', pathParameters: { id: 'w1' }, claims: ADMIN }));
    expect(res.statusCode).toBe(204);
    expect(ebMock.commandCalls(PutEventsCommand)).toHaveLength(1);
  });

  it('idempotente: si ya estaba cancelado responde 204 sin emitir otro evento', async () => {
    ddbMock.on(UpdateCommand).rejects(new ConditionalCheckFailedException({ message: 'x', $metadata: {} }));
    ddbMock.on(GetCommand).resolves({ Item: { ...storedWorkshop, status: 'cancelled' } });
    const res = await remove(makeEvent({ method: 'DELETE', pathParameters: { id: 'w1' }, claims: ADMIN }));
    expect(res.statusCode).toBe(204);
    expect(ebMock.commandCalls(PutEventsCommand)).toHaveLength(0);
  });
});

describe('GET /workshops', () => {
  it('usa GSI2 al filtrar por categoría y devuelve nextToken', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [storedWorkshop], LastEvaluatedKey: { PK: 'x', SK: 'y' } });
    const res = await list(makeEvent({ query: { category: 'Cloud', limit: '1' } }));
    const input = ddbMock.commandCalls(QueryCommand)[0].args[0].input;
    expect(input.IndexName).toBe('GSI2');
    expect(input.ExpressionAttributeValues?.[':pk']).toBe('CATEGORY#cloud');
    expect(input.Limit).toBe(1);
    expect(body(res).nextToken).toBeDefined();
    expect(res.headers?.['Cache-Control']).toContain('max-age');
  });

  it('400 con un nextToken corrupto', async () => {
    const res = await list(makeEvent({ query: { nextToken: '%%%no-es-base64' } }));
    expect(res.statusCode).toBe(400);
  });
});
