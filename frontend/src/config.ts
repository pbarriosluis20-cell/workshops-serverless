export interface AppConfig {
  region: string;
  userPoolId: string;
  userPoolClientId: string;
  apiBase: string;
  env: string;
}

let current: AppConfig | undefined;

/** En producción lee /config.json (lo genera CDK); en desarrollo local, /config.dev.json */
export async function loadConfig(): Promise<AppConfig> {
  const file = import.meta.env.DEV ? '/config.dev.json' : '/config.json';
  const res = await fetch(file, { cache: 'no-store' });
  if (!res.ok) throw new Error(`No se encontró ${file}`);
  current = (await res.json()) as AppConfig;
  return current;
}

export function getConfig(): AppConfig {
  if (!current) throw new Error('La configuración aún no se cargó');
  return current;
}
