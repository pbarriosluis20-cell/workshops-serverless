import * as fs from 'fs';
import * as path from 'path';
import { Annotations, CfnOutput, Duration, RemovalPolicy, Stack, StackProps } from 'aws-cdk-lib';
import * as apigw from 'aws-cdk-lib/aws-apigateway';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as wafv2 from 'aws-cdk-lib/aws-wafv2';
import { Construct } from 'constructs';
import { EnvConfig } from './config';

export interface FrontStackProps extends StackProps {
  cfg: EnvConfig;
  api: apigw.RestApi;
  userPool: cognito.IUserPool;
  userPoolClient: cognito.IUserPoolClient;
}

export class FrontStack extends Stack {
  constructor(scope: Construct, id: string, props: FrontStackProps) {
    super(scope, id, props);
    const { cfg } = props;

    // 1) Bucket PRIVADO del sitio (sin "static website hosting": solo CloudFront lo lee vía OAC)
    const siteBucket = new s3.Bucket(this, 'SiteBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // 2) WAF (solo si cfg.enableWaf): límite por IP + reglas administradas de AWS
    let webAclArn: string | undefined;
    if (cfg.enableWaf) {
      const visibility = (name: string) => ({
        cloudWatchMetricsEnabled: true,
        sampledRequestsEnabled: true,
        metricName: `workshops-${cfg.envName}-${name}`,
      });
      const managed = (name: string, priority: number) => ({
        name,
        priority,
        overrideAction: { none: {} },
        statement: { managedRuleGroupStatement: { vendorName: 'AWS', name } },
        visibilityConfig: visibility(name),
      });
      const acl = new wafv2.CfnWebACL(this, 'WebAcl', {
        name: `workshops-${cfg.envName}`,
        scope: 'CLOUDFRONT', // obligatorio en us-east-1
        defaultAction: { allow: {} },
        visibilityConfig: visibility('waf'),
        rules: [
          {
            name: 'RateLimitPerIp',
            priority: 0,
            action: { block: {} },
            statement: { rateBasedStatement: { limit: cfg.wafRateLimit, aggregateKeyType: 'IP' } },
            visibilityConfig: visibility('rate-limit'),
          },
          managed('AWSManagedRulesCommonRuleSet', 1),       // OWASP comunes, incluye XSS
          managed('AWSManagedRulesSQLiRuleSet', 2),         // inyección SQL
          managed('AWSManagedRulesKnownBadInputsRuleSet', 3),
        ],
      });
      webAclArn = acl.attrArn;
    }

    // 3) Reescritura SPA: rutas sin extensión → /index.html (solo en el behavior del sitio)
    const spaRewrite = new cloudfront.Function(this, 'SpaRewrite', {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(
        "function handler(event) { var r = event.request; if (r.uri.indexOf('.') === -1) { r.uri = '/index.html'; } return r; }",
      ),
    });

    // 4) Caché de la API: respeta Cache-Control del origen (máx. 60 s).
    //    Authorization forma parte de la clave de caché (y así llega al origen).
    const apiCachePolicy = new cloudfront.CachePolicy(this, 'ApiCachePolicy', {
      cachePolicyName: `workshops-${cfg.envName}-api`,
      minTtl: Duration.seconds(0),
      defaultTtl: Duration.seconds(0),
      maxTtl: Duration.seconds(60),
      headerBehavior: cloudfront.CacheHeaderBehavior.allowList('Authorization'),
      queryStringBehavior: cloudfront.CacheQueryStringBehavior.all(),
      enableAcceptEncodingGzip: true,
      enableAcceptEncodingBrotli: true,
    });

    // 5) Distribución: /* → S3 (OAC) y /api/* → API Gateway
    const distribution = new cloudfront.Distribution(this, 'Distribution', {
      comment: `workshops-${cfg.envName}`,
      defaultRootObject: 'index.html',
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      webAclId: webAclArn,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
        functionAssociations: [{ function: spaRewrite, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
      },
      additionalBehaviors: {
        '/api/*': {
          origin: new origins.RestApiOrigin(props.api), // originPath = /<stage>
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: apiCachePolicy,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
      },
    });

    // 6) Subir el build + config.json con los valores de ESTE entorno
    const distPath = path.join(__dirname, '..', 'frontend', 'dist');
    const siteSource = fs.existsSync(distPath)
      ? s3deploy.Source.asset(distPath)
      : s3deploy.Source.data('index.html', '<h1>Falta compilar el frontend: npm run front:build</h1>');
    if (!fs.existsSync(distPath)) {
      Annotations.of(this).addWarning('frontend/dist no existe: ejecuta "npm run front:build" antes de desplegar');
    }

    new s3deploy.BucketDeployment(this, 'DeploySite', {
      destinationBucket: siteBucket,
      sources: [
        siteSource,
        s3deploy.Source.jsonData('config.json', {
          region: this.region,
          userPoolId: props.userPool.userPoolId,
          userPoolClientId: props.userPoolClient.userPoolClientId,
          apiBase: '/api',
          env: cfg.envName,
        }),
      ],
      distribution,              // invalida la caché de CloudFront tras subir
      distributionPaths: ['/*'],
      memoryLimit: 512,
    });

    new CfnOutput(this, 'SiteUrl', { value: `https://${distribution.distributionDomainName}` });
    new CfnOutput(this, 'DistributionId', { value: distribution.distributionId });
  }
}
