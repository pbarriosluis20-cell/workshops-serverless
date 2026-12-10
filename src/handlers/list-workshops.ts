import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLE } from '../shared/ddb';
import { decodeToken, encodeToken, handle, json } from '../shared/http';
import { toPublic } from '../shared/workshop';

// GET /api/workshops?limit=20&category=cloud&nextToken=...
export const handler = handle(async (event) => {
  const qs = event.queryStringParameters ?? {};
  const limit = Math.min(Math.max(Number(qs.limit) || 20, 1), 50);
  const category = qs.category?.trim().toLowerCase();

  const res = await ddb.send(new QueryCommand({
    TableName: TABLE,
    IndexName: category ? 'GSI2' : 'GSI1',
    KeyConditionExpression: category ? 'GSI2PK = :pk' : 'GSI1PK = :pk',
    ExpressionAttributeValues: { ':pk': category ? `CATEGORY#${category}` : 'WORKSHOP#ALL' },
    Limit: limit,
    ExclusiveStartKey: decodeToken(qs.nextToken),
  }));

  return json(
    event,
    200,
    { items: (res.Items ?? []).map(toPublic), nextToken: encodeToken(res.LastEvaluatedKey) },
    { 'Cache-Control': 'public, max-age=30' }, // CloudFront lo cachea 30 s
  );
});
