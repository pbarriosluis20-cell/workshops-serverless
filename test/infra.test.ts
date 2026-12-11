import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { ApiStack } from '../lib/api-stack';
import { AuthStack } from '../lib/auth-stack';
import { ACCOUNT, CONFIG } from '../lib/config';
import { DataStack } from '../lib/data-stack';
import { EventsStack } from '../lib/events-stack';

// Sintetiza los stacks en memoria (no toca AWS)
const app = new App();
const cfg = CONFIG.prod; // probamos la configuración más exigente (canary, retención)
const env = { account: '123456789012', region: 'us-east-1' };
const data = new DataStack(app, 'TestData', { env, cfg });
const auth = new AuthStack(app, 'TestAuth', { env, cfg });
const events = new EventsStack(app, 'TestEvents', { env, cfg, table: data.table });
const api = new ApiStack(app, 'TestApi', {
  env, cfg, table: data.table, assetsBucket: data.assetsBucket, userPool: auth.userPool, bus: events.bus,
});
const stacks = [data, auth, events, api];

test('la tabla usa PK/SK, on-demand y tiene GSI1 y GSI2', () => {
  Template.fromStack(data).hasResourceProperties('AWS::DynamoDB::Table', {
    KeySchema: [
      { AttributeName: 'PK', KeyType: 'HASH' },
      { AttributeName: 'SK', KeyType: 'RANGE' },
    ],
    BillingMode: 'PAY_PER_REQUEST',
    GlobalSecondaryIndexes: Match.arrayWith([
      Match.objectLike({ IndexName: 'GSI1' }),
      Match.objectLike({ IndexName: 'GSI2' }),
    ]),
  });
});

test('los buckets bloquean el acceso público', () => {
  Template.fromStack(data).hasResourceProperties('AWS::S3::Bucket', {
    PublicAccessBlockConfiguration: {
      BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true,
    },
  });
});

test('ninguna política IAM usa Action "*"', () => {
  for (const stack of stacks) {
    const policies = Template.fromStack(stack).findResources('AWS::IAM::Policy');
    for (const policy of Object.values(policies)) {
      for (const statement of policy.Properties.PolicyDocument.Statement) {
        const actions: string[] = Array.isArray(statement.Action) ? statement.Action : [statement.Action];
        expect(actions).not.toContain('*');
      }
    }
  }
});

test('las rutas de escritura usan el authorizer de Cognito', () => {
  const t = Template.fromStack(api);
  for (const method of ['POST', 'PUT', 'DELETE']) {
    t.hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: method,
      AuthorizationType: 'COGNITO_USER_POOLS',
    });
  }
});

test('el stage tiene X-Ray, access logs y throttling', () => {
  Template.fromStack(api).hasResourceProperties('AWS::ApiGateway::Stage', {
    TracingEnabled: true,
    AccessLogSetting: Match.objectLike({ DestinationArn: Match.anyValue() }),
    MethodSettings: Match.arrayWith([
      Match.objectLike({ ThrottlingRateLimit: cfg.throttle.rate, ThrottlingBurstLimit: cfg.throttle.burst }),
    ]),
  });
});

test('las Lambdas de la API se publican con alias "live" (y CodeDeploy canary si está activado)', () => {
  const template = Template.fromStack(api);
  template.hasResourceProperties('AWS::Lambda::Alias', { Name: 'live' });
  if (ACCOUNT.codeDeploy) {
    template.hasResourceProperties('AWS::CodeDeploy::DeploymentGroup', {
      DeploymentConfigName: 'CodeDeployDefault.LambdaCanary10Percent5Minutes',
      AutoRollbackConfiguration: Match.objectLike({ Enabled: true }),
    });
  } else {
    template.resourceCountIs('AWS::CodeDeploy::Application', 0);
    template.resourceCountIs('AWS::CodeDeploy::DeploymentGroup', 0);
  }
});

test('todas las Lambdas tienen X-Ray activo', () => {
  const functions = Template.fromStack(api).findResources('AWS::Lambda::Function', {
    Properties: { Runtime: Match.stringLikeRegexp('nodejs') },
  });
  for (const fn of Object.values(functions)) {
    expect(fn.Properties.TracingConfig).toEqual({ Mode: 'Active' });
  }
});
