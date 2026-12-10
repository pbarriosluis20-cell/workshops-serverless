#!/usr/bin/env node
import { App, Tags } from 'aws-cdk-lib';
import { AccountStack } from '../lib/account-stack';
import { ApiStack } from '../lib/api-stack';
import { AuthStack } from '../lib/auth-stack';
import { getConfig } from '../lib/config';
import { DataStack } from '../lib/data-stack';
import { EventsStack } from '../lib/events-stack';
import { FrontStack } from '../lib/front-stack';
import { ObservabilityStack } from '../lib/observability-stack';

const app = new App();

// Entorno elegido con:  npx cdk <comando> -c env=dev   (o env=prod)
const cfg = getConfig(app.node.tryGetContext('env') ?? 'dev');
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: cfg.region };
const prefix = `Workshops-${cfg.envName}`;

// Etiquetas para gobierno de costos (requisito: Project=Workshops, Env=Dev/Prod)
Tags.of(app).add('Project', 'Workshops');
Tags.of(app).add('Env', cfg.envName === 'prod' ? 'Prod' : 'Dev');

// Stack compartido por toda la cuenta (se despliega una vez)
new AccountStack(app, 'Workshops-Account', { env });

// ─── Las siguientes fases agregan stacks DEBAJO de esta línea ───
const data = new DataStack(app, `${prefix}-Data`, { env, cfg });
const auth = new AuthStack(app, `${prefix}-Auth`, { env, cfg });
const events = new EventsStack(app, `${prefix}-Events`, { env, cfg, table: data.table });
const api = new ApiStack(app, `${prefix}-Api`, {
  env,
  cfg,
  table: data.table,
  assetsBucket: data.assetsBucket,
  userPool: auth.userPool,
  bus: events.bus,
});
new FrontStack(app, `${prefix}-Front`, {
  env,
  cfg,
  api: api.api,
  userPool: auth.userPool,
  userPoolClient: auth.userPoolClient,
});
new ObservabilityStack(app, `${prefix}-Observability`, {
  env,
  cfg,
  api: api.api,
  table: data.table,
  apiFunctions: api.functions,
  eventFunctions: events.functions,
  dlq: events.dlq,
});
