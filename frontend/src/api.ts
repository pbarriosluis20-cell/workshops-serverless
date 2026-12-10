import { getSession } from './auth';
import { getConfig } from './config';

export interface Workshop {
  id: string;
  name: string;
  description: string;
  category: string;
  location: string;
  startAt: string;
  endAt: string;
  status: 'scheduled' | 'cancelled';
  capacity: number;
  registeredCount: number;
  hasBrochure: boolean;
}

export type WorkshopInput = Pick<
  Workshop,
  'name' | 'description' | 'category' | 'location' | 'startAt' | 'endAt' | 'capacity'
>;

interface RequestOptions {
  method?: string;
  body?: unknown;
  auth?: boolean;
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.auth) {
    const session = await getSession();
    if (!session) throw new Error('Debes iniciar sesión');
    headers.Authorization = session.idToken; // el Cognito authorizer espera el token SIN "Bearer"
  }

  const res = await fetch(`${getConfig().apiBase}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 204) return undefined as T;

  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.detail ?? data?.title ?? `Error ${res.status}`);
  return data as T;
}

export const api = {
  /** fresh=true evita la caché de 30 s de CloudFront (útil justo después de un cambio) */
  list(params: { nextToken?: string; category?: string; fresh?: boolean } = {}) {
    const qs = new URLSearchParams();
    if (params.nextToken) qs.set('nextToken', params.nextToken);
    if (params.category) qs.set('category', params.category);
    if (params.fresh) qs.set('t', String(Date.now()));
    const q = qs.toString();
    return request<{ items: Workshop[]; nextToken?: string }>(`/workshops${q ? `?${q}` : ''}`);
  },
  create: (w: WorkshopInput) => request<Workshop>('/workshops', { method: 'POST', body: w, auth: true }),
  update: (id: string, w: WorkshopInput) =>
    request<Workshop>(`/workshops/${id}`, { method: 'PUT', body: w, auth: true }),
  cancel: (id: string) => request<void>(`/workshops/${id}`, { method: 'DELETE', auth: true }),
  register: (id: string) =>
    request<{ status: 'registered' | 'already_registered' }>(`/workshops/${id}/register`, {
      method: 'POST',
      auth: true,
    }),
  brochureUrl: (id: string) => request<{ url: string }>(`/workshops/${id}/brochure`),
  brochureUploadUrl: (id: string, contentType: string) =>
    request<{ uploadUrl: string }>(`/workshops/${id}/brochure/upload-url`, {
      method: 'POST',
      body: { contentType },
      auth: true,
    }),
};
