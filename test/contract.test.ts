import { readFileSync } from 'fs';
import { join } from 'path';
import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';
import {
  DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { mockClient } from 'aws-sdk-client-mock';
import { parse } from 'yaml';
import { handler as create } from '../src/handlers/create-workshop';
import { handler as get } from '../src/handlers/get-workshop';
import { handler as health } from '../src/handlers/health';
import { handler as list } from '../src/handlers/list-workshops';
import { handler as register } from '../src/handlers/register';
import { ADMIN, makeEvent, storedWorkshop, STUDENT, validWorkshop } from './helpers';

// Carga el contrato y registra sus schemas en Ajv
const doc = parse(readFileSync(join(__dirname, '..', 'openapi', 'openapi.yaml'), 'utf8'));
const ajv = new Ajv({ strict: false, allErrors: true });
addFormats(ajv);
ajv.addSchema({ $id: 'openapi', components: doc.components });

function expectMatches(schemaName: string, data: unknown) {
  const validate = ajv.getSchema(`openapi#/components/schemas/${schemaName}`);
  if (!validate) throw new Error(`El schema ${schemaName} no existe en openapi.yaml`);
  if (!validate(data)) {
    throw new Error(`No cumple ${schemaName}:\n${JSON.stringify(validate.errors, null, 2)}`);
  }
}

const ddbMock = mockClient(DynamoDBDocumentClient);
const ebMock = mockClient(EventBridgeClient);
beforeEach(() => {
  ddbMock.reset();
  ebMock.reset();
  ebMock.on(PutEventsCommand).resolves({ FailedEntryCount: 0, Entries: [] });
});

describe('Contrato OpenAPI', () => {
  it('el ejemplo de entrada cumple WorkshopInput', () => {
    expectMatches('WorkshopInput', validWorkshop);
  });

  it('GET /healthz → Health', async () => {
    expectMatches('Health', JSON.parse((await health(makeEvent())).body));
  });

  it('GET /workshops → WorkshopList', async () => {
    ddbMock.on(QueryCommand).resolves({ Items: [storedWorkshop], LastEvaluatedKey: { PK: 'a', SK: 'b' } });
    const res = await list(makeEvent());
    expect(res.statusCode).toBe(200);
    expectMatches('WorkshopList', JSON.parse(res.body));
  });

  it('GET /workshops/{id} → Workshop', async () => {
    ddbMock.on(GetCommand).resolves({ Item: storedWorkshop });
    const res = await get(makeEvent({ pathParameters: { id: 'w1' } }));
    expectMatches('Workshop', JSON.parse(res.body));
  });

  it('GET /workshops/{id} inexistente → 404 Problem', async () => {
    ddbMock.on(GetCommand).resolves({});
    const res = await get(makeEvent({ pathParameters: { id: 'nope' } }));
    expect(res.statusCode).toBe(404);
    expectMatches('Problem', JSON.parse(res.body));
  });

  it('POST /workshops → 201 Workshop', async () => {
    ddbMock.on(PutCommand).resolves({});
    const res = await create(makeEvent({ method: 'POST', body: validWorkshop, claims: ADMIN }));
    expect(res.statusCode).toBe(201);
    expectMatches('Workshop', JSON.parse(res.body));
  });

  it('POST /workshops inválido → 400 Problem', async () => {
    const res = await create(makeEvent({ method: 'POST', body: { name: 'x' }, claims: ADMIN }));
    expect(res.statusCode).toBe(400);
    expectMatches('Problem', JSON.parse(res.body));
  });

  it('POST /workshops/{id}/register → 201 Registration', async () => {
    ddbMock.on(GetCommand).resolves({ Item: storedWorkshop });
    ddbMock.on(TransactWriteCommand).resolves({});
    const res = await register(makeEvent({ method: 'POST', pathParameters: { id: 'w1' }, claims: STUDENT }));
    expectMatches('Registration', JSON.parse(res.body));
  });
});
