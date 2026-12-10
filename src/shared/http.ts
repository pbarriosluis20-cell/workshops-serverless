import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { ZodError } from 'zod';
import { logger } from './observability';

/** Error con código HTTP. Se lanza desde cualquier parte y handle() lo convierte en problem+json. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly title: string,
    public readonly detail?: string,
  ) {
    super(detail ?? title);
  }
}

const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '').split(',').filter(Boolean);

/** CORS restrictivo: solo responde con Allow-Origin si el origen está en la lista. */
export function corsHeaders(event: APIGatewayProxyEvent): Record<string, string> {
  const origin = event.headers?.origin ?? event.headers?.Origin;
  if (origin && allowedOrigins.includes(origin)) {
    return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
  }
  return {};
}

export function json(
  event: APIGatewayProxyEvent,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): APIGatewayProxyResult {
  return {
    statusCode: status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(event), ...headers },
    body: JSON.stringify(body),
  };
}

export function noContent(event: APIGatewayProxyEvent): APIGatewayProxyResult {
  return { statusCode: 204, headers: corsHeaders(event), body: '' };
}

/** Error con formato RFC 9457 (application/problem+json). */
export function problem(
  event: APIGatewayProxyEvent,
  status: number,
  title: string,
  detail?: string,
): APIGatewayProxyResult {
  return {
    statusCode: status,
    headers: { 'Content-Type': 'application/problem+json', ...corsHeaders(event) },
    body: JSON.stringify({
      type: 'about:blank',
      title,
      status,
      detail,
      instance: event.path,
      requestId: event.requestContext?.requestId,
    }),
  };
}

/** Lee y parsea el cuerpo JSON. Lanza 400 si falta o es inválido. */
export function parseBody(event: APIGatewayProxyEvent): unknown {
  if (!event.body) throw new HttpError(400, 'Bad Request', 'Falta el cuerpo JSON');
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Bad Request', 'El cuerpo no es JSON válido');
  }
}

/** Devuelve el {id} de la ruta o lanza 400. */
export function pathId(event: APIGatewayProxyEvent): string {
  const id = event.pathParameters?.id;
  if (!id) throw new HttpError(400, 'Bad Request', 'Falta el id en la ruta');
  return id;
}

/** Paginación: LastEvaluatedKey de DynamoDB <-> token opaco en base64url. */
export function encodeToken(key?: Record<string, unknown>): string | undefined {
  return key ? Buffer.from(JSON.stringify(key)).toString('base64url') : undefined;
}

export function decodeToken(token?: string): Record<string, unknown> | undefined {
  if (!token) return undefined;
  try {
    return JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
  } catch {
    throw new HttpError(400, 'Bad Request', 'nextToken inválido');
  }
}

type ApiHandler = (event: APIGatewayProxyEvent) => Promise<APIGatewayProxyResult>;

/** Envoltorio común: agrega contexto a los logs y convierte errores en problem+json. */
export function handle(fn: ApiHandler): ApiHandler {
  return async (event) => {
    logger.appendKeys({
      requestId: event.requestContext?.requestId,
      route: `${event.httpMethod} ${event.resource}`,
    });
    try {
      return await fn(event);
    } catch (err) {
      if (err instanceof HttpError) {
        return problem(event, err.status, err.title, err.detail);
      }
      if (err instanceof ZodError) {
        const detail = err.issues.map((i) => `${i.path.join('.') || '(body)'}: ${i.message}`).join('; ');
        return problem(event, 400, 'Validation failed', detail);
      }
      logger.error('Error no controlado', err as Error);
      return problem(event, 500, 'Internal Server Error', 'Ocurrió un error inesperado');
    }
  };
}
