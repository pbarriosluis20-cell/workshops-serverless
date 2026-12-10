import { handle, json } from '../shared/http';

// Lo usa el smoke test del pipeline tras cada despliegue.
export const handler = handle(async (event) =>
  json(event, 200, {
    status: 'ok',
    service: 'workshops',
    env: process.env.APP_ENV,
    version: process.env.APP_VERSION ?? 'local',
    time: new Date().toISOString(),
  }, { 'Cache-Control': 'no-store' }),
);
