import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { tracer } from './observability';

export const TABLE = process.env.TABLE_NAME ?? '';

// captureAWSv3Client hace que cada llamada a DynamoDB aparezca como subsegmento en X-Ray.
// El cliente se crea FUERA del handler para reutilizar conexiones entre invocaciones.
export const ddb = DynamoDBDocumentClient.from(tracer.captureAWSv3Client(new DynamoDBClient({})), {
  marshallOptions: { removeUndefinedValues: true },
});

/**
 * Construye "SET #a = :a, #b = :b" usando alias (#) para TODOS los atributos.
 * Así no chocamos con palabras reservadas de DynamoDB (name, status, capacity, location...).
 */
export function buildSet(fields: Record<string, unknown>) {
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  const parts = Object.entries(fields).map(([key, value]) => {
    names[`#${key}`] = key;
    values[`:${key}`] = value;
    return `#${key} = :${key}`;
  });
  return {
    UpdateExpression: `SET ${parts.join(', ')}`,
    ExpressionAttributeNames: names,
    ExpressionAttributeValues: values,
  };
}
