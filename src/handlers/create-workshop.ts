import { randomUUID } from 'crypto';
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { requireAdmin } from '../shared/auth';
import { ddb, TABLE } from '../shared/ddb';
import { publish } from '../shared/events';
import { handle, json, parseBody } from '../shared/http';
import { indexKeys, normalize, toPublic, WorkshopInputSchema, workshopKey } from '../shared/workshop';

export const handler = handle(async (event) => {
  requireAdmin(event);
  const input = normalize(WorkshopInputSchema.parse(parseBody(event)));

  const id = randomUUID();
  const now = new Date().toISOString();
  const item = {
    ...workshopKey(id),
    ...indexKeys(input),
    entityType: 'Workshop',
    id,
    ...input,
    status: 'scheduled',
    registeredCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  await ddb.send(new PutCommand({
    TableName: TABLE,
    Item: item,
    ConditionExpression: 'attribute_not_exists(PK)', // nunca sobrescribir
  }));

  await publish([{
    detailType: 'WORKSHOP_CREATED',
    detail: { workshopId: id, name: input.name, startAt: input.startAt, category: input.category },
  }]);

  return json(event, 201, toPublic(item), { Location: `/api/workshops/${id}` });
});
