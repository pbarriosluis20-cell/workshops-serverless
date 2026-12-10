import type { APIGatewayProxyEvent } from 'aws-lambda';

interface EventOptions {
  method?: string;
  body?: unknown;
  pathParameters?: Record<string, string>;
  query?: Record<string, string>;
  claims?: Record<string, string>;
}

/** Construye un evento de API Gateway mínimo para invocar un handler. */
export function makeEvent(opts: EventOptions = {}): APIGatewayProxyEvent {
  return {
    httpMethod: opts.method ?? 'GET',
    path: '/api/test',
    resource: '/api/test',
    body: opts.body === undefined ? null : JSON.stringify(opts.body),
    headers: {},
    multiValueHeaders: {},
    isBase64Encoded: false,
    pathParameters: opts.pathParameters ?? null,
    queryStringParameters: opts.query ?? null,
    multiValueQueryStringParameters: null,
    stageVariables: null,
    requestContext: {
      requestId: 'test-request',
      authorizer: opts.claims ? { claims: opts.claims } : undefined,
    },
  } as unknown as APIGatewayProxyEvent;
}

export const ADMIN = { sub: 'admin-1', email: 'admin@test.com', 'cognito:groups': 'admin' };
export const STUDENT = { sub: 'student-1', email: 'student@test.com' };

export const validWorkshop = {
  name: 'Introducción a AWS Lambda',
  description: 'Taller práctico de serverless',
  category: 'Cloud',
  location: 'Laboratorio 3',
  startAt: '2030-03-10T15:00:00-05:00',
  endAt: '2030-03-10T18:00:00-05:00',
  capacity: 25,
};

/** Un taller tal como está guardado en DynamoDB */
export const storedWorkshop = {
  PK: 'WORKSHOP#w1', SK: 'META',
  GSI1PK: 'WORKSHOP#ALL', GSI1SK: '2030-03-10T20:00:00.000Z',
  GSI2PK: 'CATEGORY#cloud', GSI2SK: '2030-03-10T20:00:00.000Z',
  entityType: 'Workshop',
  id: 'w1',
  name: 'Introducción a AWS Lambda',
  description: 'Taller práctico de serverless',
  category: 'cloud',
  location: 'Laboratorio 3',
  startAt: '2030-03-10T20:00:00.000Z',
  endAt: '2030-03-10T23:00:00.000Z',
  status: 'scheduled',
  capacity: 25,
  registeredCount: 3,
  createdAt: '2029-12-01T00:00:00.000Z',
  updatedAt: '2029-12-01T00:00:00.000Z',
};
