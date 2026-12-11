import { CfnOutput, Duration, RemovalPolicy, Stack, StackProps } from 'aws-cdk-lib';
import * as apigw from 'aws-cdk-lib/aws-apigateway';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as codedeploy from 'aws-cdk-lib/aws-codedeploy';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as events from 'aws-cdk-lib/aws-events';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { Construct } from 'constructs';
import { ACCOUNT, EnvConfig } from './config';
import { AppFunction } from './constructs/app-function';

export interface ApiStackProps extends StackProps {
  cfg: EnvConfig;
  table: dynamodb.ITable;
  assetsBucket: s3.IBucket;
  userPool: cognito.IUserPool;
  bus: events.IEventBus;
}

interface ApiFn {
  fn: AppFunction;
  alias: lambda.Alias;
}

export class ApiStack extends Stack {
  public readonly api: apigw.RestApi;
  public readonly functions: Record<string, lambda.IFunction> = {};
  private readonly cfg: EnvConfig;
  private readonly baseEnv: Record<string, string>;
  private readonly deployApp?: codedeploy.LambdaApplication;

  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);
    const { cfg, table, bus, assetsBucket } = props;
    this.cfg = cfg;
    if (ACCOUNT.codeDeploy) {
      this.deployApp = new codedeploy.LambdaApplication(this, 'DeployApp', {
        applicationName: `workshops-${cfg.envName}`,
      });
    }
    this.baseEnv = {
      TABLE_NAME: table.tableName,
      EVENT_BUS_NAME: bus.eventBusName,
      ALLOWED_ORIGINS: cfg.corsOrigins.join(','),
    };

    // ───────────── Lambdas (una por endpoint) ─────────────
    const health = this.apiFunction('Health', 'health.ts', { APP_VERSION: process.env.GITHUB_SHA ?? 'local' });
    const list = this.apiFunction('ListWorkshops', 'list-workshops.ts');
    const get = this.apiFunction('GetWorkshop', 'get-workshop.ts');
    const create = this.apiFunction('CreateWorkshop', 'create-workshop.ts');
    const update = this.apiFunction('UpdateWorkshop', 'update-workshop.ts');
    const remove = this.apiFunction('DeleteWorkshop', 'delete-workshop.ts');
    const register = this.apiFunction('Register', 'register.ts');
    const brochure = this.apiFunction('Brochure', 'brochure.ts', { ASSETS_BUCKET: assetsBucket.bucketName });

    // ───────────── Permisos mínimos (IAM explícito) ─────────────
    table.grantReadData(list.fn);
    table.grantReadData(get.fn);
    for (const f of [create, update, remove, register]) {
      table.grantReadWriteData(f.fn);
      bus.grantPutEventsTo(f.fn);
    }
    table.grantReadWriteData(brochure.fn);
    assetsBucket.grantPut(brochure.fn, 'brochures/*');
    assetsBucket.grantRead(brochure.fn, 'brochures/*');

    // ───────────── API Gateway REST ─────────────
    const accessLogs = new logs.LogGroup(this, 'AccessLogs', {
      retention: cfg.logRetention,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    this.api = new apigw.RestApi(this, 'Api', {
      restApiName: `workshops-${cfg.envName}`,
      description: 'API de talleres de formación',
      endpointTypes: [apigw.EndpointType.REGIONAL],
      cloudWatchRole: false, // el rol de cuenta ya lo creó Workshops-Account
      deployOptions: {
        stageName: cfg.envName,
        tracingEnabled: true, // X-Ray en API Gateway
        metricsEnabled: true,
        throttlingRateLimit: cfg.throttle.rate,   // throttling por stage
        throttlingBurstLimit: cfg.throttle.burst,
        accessLogDestination: new apigw.LogGroupLogDestination(accessLogs),
        accessLogFormat: apigw.AccessLogFormat.jsonWithStandardFields({
          caller: false, httpMethod: true, ip: true, protocol: true, requestTime: true,
          resourcePath: true, responseLength: true, status: true, user: true,
        }),
        methodOptions: {
          // Límite más estricto para la inscripción (evita abuso)
          '/api/workshops/{id}/register/POST': { throttlingRateLimit: 5, throttlingBurstLimit: 10 },
        },
      },
      defaultCorsPreflightOptions: cfg.corsOrigins.length
        ? {
            allowOrigins: cfg.corsOrigins,
            allowHeaders: ['Content-Type', 'Authorization'],
            allowMethods: apigw.Cors.ALL_METHODS,
          }
        : undefined,
    });

    // Errores generados por el propio API Gateway (401, 403, 400 del validador, 429...)
    // también salen como application/problem+json
    const problemResponse = (type: apigw.ResponseType, title: string, status?: number) =>
      this.api.addGatewayResponse(`Gw${type.responseType}`, {
        type,
        statusCode: status ? String(status) : undefined,
        responseHeaders: { 'Content-Type': "'application/problem+json'" },
        templates: {
          'application/json':
            `{"type":"about:blank","title":"${title}",${status ? `"status":${status},` : ''}` +
            '"detail":$context.error.messageString,"requestId":"$context.requestId"}',
        },
      });
    problemResponse(apigw.ResponseType.BAD_REQUEST_BODY, 'Bad Request', 400);
    problemResponse(apigw.ResponseType.UNAUTHORIZED, 'Unauthorized', 401);
    problemResponse(apigw.ResponseType.ACCESS_DENIED, 'Forbidden', 403);
    problemResponse(apigw.ResponseType.THROTTLED, 'Too Many Requests', 429);
    problemResponse(apigw.ResponseType.DEFAULT_4XX, 'Client Error');
    problemResponse(apigw.ResponseType.DEFAULT_5XX, 'Server Error');

    // Cognito authorizer: valida la firma y expiración del ID token
    const authorizer = new apigw.CognitoUserPoolsAuthorizer(this, 'Authorizer', {
      cognitoUserPools: [props.userPool],
      authorizerName: `workshops-${cfg.envName}-cognito`,
    });
    const auth: apigw.MethodOptions = { authorizer, authorizationType: apigw.AuthorizationType.COGNITO };

    // Request validator + modelo JSON Schema para POST/PUT de talleres
    const bodyValidator = this.api.addRequestValidator('BodyValidator', {
      requestValidatorName: 'validate-body',
      validateRequestBody: true,
      validateRequestParameters: false,
    });
    const S = apigw.JsonSchemaType;
    const workshopModel = this.api.addModel('WorkshopInputModel', {
      contentType: 'application/json',
      modelName: 'WorkshopInput',
      schema: {
        schema: apigw.JsonSchemaVersion.DRAFT4,
        title: 'WorkshopInput',
        type: S.OBJECT,
        additionalProperties: false,
        required: ['name', 'description', 'category', 'location', 'startAt', 'endAt', 'capacity'],
        properties: {
          name: { type: S.STRING, minLength: 3, maxLength: 120 },
          description: { type: S.STRING, minLength: 1, maxLength: 2000 },
          category: { type: S.STRING, minLength: 2, maxLength: 40 },
          location: { type: S.STRING, minLength: 2, maxLength: 200 },
          startAt: { type: S.STRING, minLength: 10 },
          endAt: { type: S.STRING, minLength: 10 },
          capacity: { type: S.INTEGER, minimum: 1, maximum: 1000 },
        },
      },
    });
    const adminWithBody: apigw.MethodOptions = {
      ...auth,
      requestValidator: bodyValidator,
      requestModels: { 'application/json': workshopModel },
    };

    // ───────────── Rutas ─────────────
    const integ = (f: ApiFn) => new apigw.LambdaIntegration(f.alias); // siempre al alias "live"
    const root = this.api.root.addResource('api');
    root.addResource('healthz').addMethod('GET', integ(health));

    const workshops = root.addResource('workshops');
    workshops.addMethod('GET', integ(list));
    workshops.addMethod('POST', integ(create), adminWithBody);

    const one = workshops.addResource('{id}');
    one.addMethod('GET', integ(get));
    one.addMethod('PUT', integ(update), adminWithBody);
    one.addMethod('DELETE', integ(remove), auth);
    one.addResource('register').addMethod('POST', integ(register), auth);

    const brochureRes = one.addResource('brochure');
    brochureRes.addMethod('GET', integ(brochure));
    brochureRes.addResource('upload-url').addMethod('POST', integ(brochure), auth);

    new CfnOutput(this, 'ApiUrl', { value: this.api.urlForPath('/api') });
  }

  /** Crea Lambda + alias "live" (+ grupo de CodeDeploy blue/green si está activado). */
  private apiFunction(name: string, entry: string, extraEnv: Record<string, string> = {}): ApiFn {
    const fn = new AppFunction(this, name, {
      cfg: this.cfg,
      entry,
      environment: { ...this.baseEnv, ...extraEnv },
    });
    const alias = new lambda.Alias(this, `${name}Live`, { aliasName: 'live', version: fn.currentVersion });

    if (this.deployApp) {
      const alarms: cloudwatch.IAlarm[] = [];
      if (this.cfg.canary) {
        alarms.push(new cloudwatch.Alarm(this, `${name}CanaryErrors`, {
          alarmName: `workshops-${this.cfg.envName}-${name}-canary-errors`,
          alarmDescription: 'Errores en el alias durante un despliegue canary: dispara rollback',
          metric: alias.metricErrors({ period: Duration.minutes(1), statistic: 'Sum' }),
          threshold: 1,
          evaluationPeriods: 1,
          treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        }));
      }

      new codedeploy.LambdaDeploymentGroup(this, `${name}Deployment`, {
        application: this.deployApp,
        alias,
        deploymentConfig: this.cfg.canary
          ? codedeploy.LambdaDeploymentConfig.CANARY_10PERCENT_5MINUTES
          : codedeploy.LambdaDeploymentConfig.ALL_AT_ONCE,
        alarms,
        autoRollback: { failedDeployment: true, deploymentInAlarm: this.cfg.canary },
      });
    }

    this.functions[name] = fn;
    return { fn, alias };
  }
}
