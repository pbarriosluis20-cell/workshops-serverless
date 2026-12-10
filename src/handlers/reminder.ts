import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLE } from '../shared/ddb';
import { AppEvent, publish } from '../shared/events';
import { logger } from '../shared/observability';

const HOUR = 60 * 60 * 1000;

/**
 * La invoca EventBridge Scheduler cada hora.
 * Busca talleres que empiezan entre ahora+24h y ahora+25h (GSI1, ordenado por startAt)
 * y emite un evento WORKSHOP_REMINDER por cada uno.
 */
export const handler = async () => {
  const now = Date.now();
  const from = new Date(now + 24 * HOUR).toISOString();
  const to = new Date(now + 25 * HOUR).toISOString();

  const workshops: Record<string, unknown>[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const res = await ddb.send(new QueryCommand({
      TableName: TABLE,
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk AND GSI1SK BETWEEN :from AND :to',
      FilterExpression: '#status = :scheduled',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: { ':pk': 'WORKSHOP#ALL', ':from': from, ':to': to, ':scheduled': 'scheduled' },
      ExclusiveStartKey: startKey,
    }));
    workshops.push(...(res.Items ?? []));
    startKey = res.LastEvaluatedKey;
  } while (startKey);

  const events: AppEvent[] = workshops.map((w) => ({
    detailType: 'WORKSHOP_REMINDER',
    detail: { workshopId: w.id, name: w.name, startAt: w.startAt, location: w.location },
  }));
  for (let i = 0; i < events.length; i += 10) {           // PutEvents acepta 10 por llamada
    await publish(events.slice(i, i + 10), 'workshops.scheduler');
  }

  logger.info('Recordatorios emitidos', { count: events.length, from, to });
  return { count: events.length };
};
