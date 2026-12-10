import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { requireAdmin } from '../shared/auth';
import { buildSet, ddb, TABLE } from '../shared/ddb';
import { publish } from '../shared/events';
import { handle, HttpError, json, parseBody, pathId } from '../shared/http';
import {
  getWorkshopOr404, indexKeys, normalize, toPublic, WorkshopInputSchema, workshopKey,
} from '../shared/workshop';

// PUT = reemplazo completo de los campos editables
export const handler = handle(async (event) => {
  requireAdmin(event);
  const id = pathId(event);
  const input = normalize(WorkshopInputSchema.parse(parseBody(event)));
  const { GSI1SK, GSI2PK, GSI2SK } = indexKeys(input);

  const set = buildSet({ ...input, GSI1SK, GSI2PK, GSI2SK, updatedAt: new Date().toISOString() });
  try {
    const res = await ddb.send(new UpdateCommand({
      TableName: TABLE,
      Key: workshopKey(id),
      ...set,
      // Debe existir y la nueva capacidad no puede ser menor que los ya inscritos
      ConditionExpression: 'attribute_exists(PK) AND #registeredCount <= :capacity',
      ExpressionAttributeNames: { ...set.ExpressionAttributeNames, '#registeredCount': 'registeredCount' },
      ReturnValues: 'ALL_NEW',
    }));

    await publish([{
      detailType: 'WORKSHOP_UPDATED',
      detail: { workshopId: id, name: input.name, startAt: input.startAt },
    }]);
    return json(event, 200, toPublic(res.Attributes ?? {}));
  } catch (err) {
    if (err instanceof ConditionalCheckFailedException) {
      await getWorkshopOr404(id); // si no existe → 404
      throw new HttpError(409, 'Conflict', 'La capacidad no puede ser menor que los inscritos actuales');
    }
    throw err;
  }
});
