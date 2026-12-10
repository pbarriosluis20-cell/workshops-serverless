import type { APIGatewayProxyEvent } from 'aws-lambda';
import { HttpError } from './http';

export interface Caller {
  sub: string;
  email: string;
  groups: string[];
}

/**
 * Lee los "claims" del ID token que API Gateway ya validó con el Cognito authorizer.
 * Si la ruta no tiene authorizer (rutas públicas), devuelve null.
 */
export function getCaller(event: APIGatewayProxyEvent): Caller | null {
  const claims = event.requestContext?.authorizer?.claims as Record<string, unknown> | undefined;
  if (!claims?.sub) return null;

  // En API Gateway REST los grupos llegan como texto ("admin" o "[admin, otro]").
  const raw = claims['cognito:groups'];
  const groups = Array.isArray(raw)
    ? raw.map(String)
    : String(raw ?? '').replace(/[[\]]/g, '').split(/[,\s]+/).filter(Boolean);

  return { sub: String(claims.sub), email: String(claims.email ?? ''), groups };
}

/** Exige un usuario autenticado (cualquier rol). */
export function requireUser(event: APIGatewayProxyEvent): Caller {
  const caller = getCaller(event);
  if (!caller) throw new HttpError(401, 'Unauthorized', 'Debes iniciar sesión');
  return caller;
}

/** Exige que el usuario pertenezca al grupo "admin". */
export function requireAdmin(event: APIGatewayProxyEvent): Caller {
  const caller = requireUser(event);
  if (!caller.groups.includes('admin')) {
    throw new HttpError(403, 'Forbidden', 'Se requiere rol admin');
  }
  return caller;
}
