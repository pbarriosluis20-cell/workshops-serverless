import { TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { requireUser } from '../shared/auth';
import { ddb, TABLE } from '../shared/ddb';
import { publish } from '../shared/events';
import { handle, HttpError, json, pathId } from '../shared/http';
import { getWorkshopOr404, workshopKey } from '../shared/workshop';

export const handler = handle(async (event) => {
  const user = requireUser(event);
  const id = pathId(event);
  const workshop = await getWorkshopOr404(id);
  if (workshop.status !== 'scheduled') {
    throw new HttpError(409, 'Conflict', 'El taller está cancelado');
  }

  const now = new Date().toISOString();
  try {
    await ddb.send(new TransactWriteCommand({
      TransactItems: [
        { // 1) Inscripción: solo si NO existe → evita duplicados (idempotencia)
          Put: {
            TableName: TABLE,
            Item: {
              PK: `WORKSHOP#${id}`,
              SK: `REG#USER#${user.sub}`,
              entityType: 'Registration',
              workshopId: id,
              userId: user.sub,
              email: user.email,
              registeredAt: now,
            },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
        { // 2) Ocupar un cupo: solo si sigue programado y hay espacio
          Update: {
            TableName: TABLE,
            Key: workshopKey(id),
            UpdateExpression: 'SET #rc = #rc + :one',
            ConditionExpression: '#status = :scheduled AND #rc < #cap',
            ExpressionAttributeNames: { '#rc': 'registeredCount', '#cap': 'capacity', '#status': 'status' },
            ExpressionAttributeValues: { ':one': 1, ':scheduled': 'scheduled' },
          },
        },
        { // 3) Perfil del usuario (se crea la primera vez que se inscribe)
          Update: {
            TableName: TABLE,
            Key: { PK: `USER#${user.sub}`, SK: 'META' },
            UpdateExpression:
              'SET #email = :email, #role = if_not_exists(#role, :student), #createdAt = if_not_exists(#createdAt, :now)',
            ExpressionAttributeNames: { '#email': 'email', '#role': 'role', '#createdAt': 'createdAt' },
            ExpressionAttributeValues: { ':email': user.email, ':student': 'student', ':now': now },
          },
        },
      ],
    }));
  } catch (err) {
    if (err instanceof TransactionCanceledException) {
      const [registration, seat] = err.CancellationReasons ?? [];
      if (registration?.Code === 'ConditionalCheckFailed') {
        // Ya estaba inscrito: respondemos OK sin duplicar ni volver a notificar
        return json(event, 200, { status: 'already_registered', workshopId: id });
      }
      if (seat?.Code === 'ConditionalCheckFailed') {
        throw new HttpError(409, 'Conflict', 'No quedan cupos o el taller fue cancelado');
      }
    }
    throw err;
  }

  await publish([{
    detailType: 'STUDENT_REGISTERED',
    detail: {
      workshopId: id,
      userId: user.sub,
      email: user.email,
      name: workshop.name,
      startAt: workshop.startAt,
      location: workshop.location,
    },
  }]);

  return json(event, 201, { status: 'registered', workshopId: id, registeredAt: now });
});
