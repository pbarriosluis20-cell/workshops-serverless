import * as path from 'path';
import { Duration, RemovalPolicy } from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, NodejsFunctionProps } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';
import { EnvConfig } from '../config';

export interface AppFunctionProps extends Omit<NodejsFunctionProps, 'entry' | 'logGroup'> {
  cfg: EnvConfig;
  /** Archivo dentro de src/handlers, p. ej. "register.ts" */
  entry: string;
}

/** NodejsFunction con: Node 24 ARM64, X-Ray, logs con retención y Powertools configurado. */
export class AppFunction extends NodejsFunction {
  constructor(scope: Construct, id: string, props: AppFunctionProps) {
    const { cfg, entry, environment, ...rest } = props;

    // Log group explícito → podemos fijar la retención (30 días dev / 90 días prod)
    const logGroup = new logs.LogGroup(scope, `${id}Logs`, {
      retention: cfg.logRetention,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    super(scope, id, {
      runtime: lambda.Runtime.NODEJS_24_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(10),
      tracing: lambda.Tracing.ACTIVE, // X-Ray
      bundling: {
        minify: true,
        sourceMap: true,
        // Solo el SDK v3 queda fuera (viene en el runtime). Los paquetes @smithy se empaquetan:
        // el SDK de X-Ray necesita versiones que el runtime de Lambda no incluye.
        externalModules: ['@aws-sdk/*'],
      },
      ...rest,
      entry: path.join(__dirname, '..', '..', 'src', 'handlers', entry),
      handler: 'handler',
      logGroup,
      environment: {
        POWERTOOLS_SERVICE_NAME: 'workshops',
        POWERTOOLS_LOG_LEVEL: cfg.envName === 'prod' ? 'INFO' : 'DEBUG',
        APP_ENV: cfg.envName,
        NODE_OPTIONS: '--enable-source-maps',
        ...environment,
      },
    });
  }
}
