import { RetentionDays } from 'aws-cdk-lib/aws-logs';
export type EnvName = 'dev' | 'prod';
/** Parámetros compartidos por toda la cuenta (se despliegan una sola vez). */
export const ACCOUNT = {
    region: 'us-east-1',
    //Usuario/organización de GitHub y el nombre EXACTO del repo (distingue mayúsculas)
    githubOwner: 'pbarriosluis20-cell',
    githubRepo: 'workshops-serverless',
    // Correo que recibe las alertas del presupuesto
    budgetEmail: 'p.barriosluis20@gmail.com',
    monthlyBudgetUsd: 10,
    // Remitente de los correos de la app (SES te enviará un enlace para verificarlo)
    senderEmail: 'p.barriosluis20@gmail.com',
    // true si la cuenta YA tiene el proveedor OIDC de GitHub (solo puede existir uno por cuenta)
    githubOidcExists: true,
    // CodeDeploy (blue/green de las Lambdas) no está disponible en el plan gratuito de AWS.
    // Ponlo en true si la cuenta pasa al plan de pago.
    codeDeploy: false,
};

export interface EnvConfig {
    envName: EnvName;
    region: string;
    /** Correo que recibe las alarmas de CloudWatch */
    alertEmail: string;
    /** Remitente de las notificaciones (debe estar verificado en SES) */
    senderEmail: string;
    /** Zona horaria para mostrar fechas en los correos */
    timeZone: string;
    /** Throttling del stage de API Gateway (peticiones por segundo y ráfaga) */
    throttle: { rate: number; burst: number };
    logRetention: RetentionDays;
    /** WAF cuesta ~9 USD/mes por entorno: solo en prod */
    enableWaf: boolean;
    /** Límite del WAF: peticiones por IP en una ventana de 5 minutos */
    wafRateLimit: number;
    /** true = CodeDeploy canary 10% por 5 min con rollback por alarma (requiere ACCOUNT.codeDeploy) */
    canary: boolean;
    /** Orígenes permitidos por CORS (además del propio dominio de CloudFront) */
    corsOrigins: string[];
    /** true = conservar tabla, usuarios y archivos al borrar el stack */
    retainData: boolean;
}

export const CONFIG: Record<EnvName, EnvConfig> = {
    dev: {
        envName: 'dev',
        region: ACCOUNT.region,
        alertEmail: 'p.barriosluis20@gmail.com',
        senderEmail: ACCOUNT.senderEmail,
        timeZone: 'America/Lima', // cámbiala por la tuya, p. ej. America/Argentina/Buenos_Aires
        throttle: { rate: 20, burst: 40 },
        logRetention: RetentionDays.ONE_MONTH,
        enableWaf: false,
        wafRateLimit: 300,
        canary: false,
        corsOrigins: ['http://localhost:5173'],
        retainData: false,
    },
    prod: {
        envName: 'prod',
        region: ACCOUNT.region,
        alertEmail: 'p.barriosluis20@gmail.com',
        senderEmail: ACCOUNT.senderEmail,
        timeZone: 'America/Lima',
        throttle: { rate: 50, burst: 100 },
        logRetention: RetentionDays.THREE_MONTHS,
        enableWaf: true,
        wafRateLimit: 300,
        canary: true,
        corsOrigins: [],
        retainData: true,
    },
};

export function getConfig(name: unknown): EnvConfig {
    if (name !== 'dev' && name !== 'prod') {
        throw new Error(`Contexto "env" inválido: ${String(name)}. Usa -c env=dev o -c env=prod`);
    }

    const cfg = CONFIG[name];
    if (cfg.alertEmail.startsWith('tu-correo') || ACCOUNT.githubOwner === 'TU_USUARIO_GITHUB') {
        throw new Error('Edita lib/config.ts: pon tu correo y tu usuario de GitHub');
    }
    return cfg;
}