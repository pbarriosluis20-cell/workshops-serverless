import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { requireAdmin } from '../shared/auth';
import { ddb, TABLE } from '../shared/ddb';
import { publish } from '../shared/events';
import { handle, noContent, pathId } from '../shared/http';
import { getWorkshopOr404, workshopKey } from '../shared/workshop';

// DELETE = borrado lógico: status → "cancelled". Se conserva el historial de inscritos
// y se les avisa por correo (evento WORKSHOP_CANCELLED).
export const handler = handle(async (event) => {
  requireAdmin(event);
  const id = pathId(event);
  try {
    const res = await ddb.send(new UpdateCommand({
      TableName: TABLE,
      Key: workshopKey(id),
      UpdateExpression: 'SET #status = :cancelled, #updatedAt = :now',
      ConditionExpression: 'attribute_exists(PK) AND #status <> :cancelled',
      ExpressionAttributeNames: { '#status': 'status', '#updatedAt': 'updatedAt' },
      ExpressionAttributeValues: { ':cancelled': 'cancelled', ':now': new Date().toISOString() },
      ReturnValues: 'ALL_NEW',
    }));
    const w = res.Attributes ?? {};
    await publish([{
      detailType: 'WORKSHOP_CANCELLED',
      detail: { workshopId: id, name: w.name, startAt: w.startAt },
    }]);
  } catch (err) {
    if (!(err instanceof ConditionalCheckFailedException)) throw err;
    await getWorkshopOr404(id); // 404 si no existe; si ya estaba cancelado, DELETE es idempotente
  }
  return noContent(event);
});
