import { CfnOutput, Duration, Stack, StackProps, Tags } from 'aws-cdk-lib';
import * as apigw from 'aws-cdk-lib/aws-apigateway';
import * as budgets from 'aws-cdk-lib/aws-budgets';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as ses from 'aws-cdk-lib/aws-ses';
import { Construct } from 'constructs';
import { ACCOUNT } from './config';

export class AccountStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);
    Tags.of(this).add('Env', 'Shared', { priority: 300 });

    // 1) Presupuesto mensual con alertas por correo (requisito obligatorio)
    const alert = (type: 'ACTUAL' | 'FORECASTED', threshold: number) => ({
      notification: {
        notificationType: type,
        comparisonOperator: 'GREATER_THAN',
        threshold,
        thresholdType: 'PERCENTAGE',
      },
      subscribers: [{ subscriptionType: 'EMAIL', address: ACCOUNT.budgetEmail }],
    });
    new budgets.CfnBudget(this, 'MonthlyBudget', {
      budget: {
        budgetName: 'workshops-monthly',
        budgetType: 'COST',
        timeUnit: 'MONTHLY',
        budgetLimit: { amount: ACCOUNT.monthlyBudgetUsd, unit: 'USD' },
      },
      notificationsWithSubscribers: [alert('ACTUAL', 50), alert('ACTUAL', 80), alert('FORECASTED', 100)],
    });

    // 2) Remitente de correos en SES (te llegará un correo con un enlace para verificarlo)
    new ses.EmailIdentity(this, 'SenderIdentity', {
      identity: ses.Identity.email(ACCOUNT.senderEmail),
    });

    // 3) Rol para que API Gateway escriba logs en CloudWatch (ajuste a nivel de cuenta)
    const apiGwLogsRole = new iam.Role(this, 'ApiGatewayCloudWatchRole', {
      assumedBy: new iam.ServicePrincipal('apigateway.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AmazonAPIGatewayPushToCloudWatchLogs'),
      ],
    });
    new apigw.CfnAccount(this, 'ApiGatewayAccount', { cloudWatchRoleArn: apiGwLogsRole.roleArn });

    // 4) GitHub Actions → AWS sin access keys (OIDC)
    // Solo puede haber un proveedor por URL en la cuenta: si ya existe, se reutiliza
    const github = ACCOUNT.githubOidcExists
      ? iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(
          this,
          'GitHubOidc',
          `arn:aws:iam::${this.account}:oidc-provider/token.actions.githubusercontent.com`,
        )
      : new iam.OpenIdConnectProvider(this, 'GitHubOidc', {
          url: 'https://token.actions.githubusercontent.com',
          clientIds: ['sts.amazonaws.com'],
        });
    const deployRole = new iam.Role(this, 'GitHubDeployRole', {
      roleName: 'workshops-github-deploy',
      description: 'Rol que asume GitHub Actions para desplegar con CDK',
      maxSessionDuration: Duration.hours(1),
      assumedBy: new iam.WebIdentityPrincipal(github.openIdConnectProviderArn, {
        StringEquals: { 'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com' },
        // Solo TU repositorio puede asumir el rol (formato clásico y formato con IDs inmutables)
        StringLike: {
          'token.actions.githubusercontent.com:sub': [
            `repo:${ACCOUNT.githubOwner}/${ACCOUNT.githubRepo}:*`,
            `repo:${ACCOUNT.githubOwner}@*/${ACCOUNT.githubRepo}@*:*`,
          ],
        },
      }),
    });
    // Mínimo privilegio: solo puede asumir los roles que creó "cdk bootstrap"
    deployRole.addToPolicy(new iam.PolicyStatement({
      sid: 'AssumeCdkBootstrapRoles',
      actions: ['sts:AssumeRole'],
      resources: [`arn:aws:iam::${this.account}:role/cdk-hnb659fds-*-${this.account}-${this.region}`],
    }));

    new CfnOutput(this, 'GitHubDeployRoleArn', { value: deployRole.roleArn });
  }
}
