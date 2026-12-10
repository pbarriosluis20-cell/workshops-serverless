import { Duration, Stack, StackProps } from 'aws-cdk-lib';
import * as apigw from 'aws-cdk-lib/aws-apigateway';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subs from 'aws-cdk-lib/aws-sns-subscriptions';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { Construct } from 'constructs';
import { EnvConfig } from './config';

export interface ObservabilityStackProps extends StackProps {
  cfg: EnvConfig;
  api: apigw.RestApi;
  table: dynamodb.ITable;
  apiFunctions: Record<string, lambda.IFunction>;
  eventFunctions: Record<string, lambda.IFunction>;
  dlq: sqs.IQueue;
}

export class ObservabilityStack extends Stack {
  constructor(scope: Construct, id: string, props: ObservabilityStackProps) {
    super(scope, id, props);
    const { cfg, api, table, dlq } = props;
    const FIVE_MIN = Duration.minutes(5);

    // Tema SNS → correo (confirma la suscripción en el correo que llega tras desplegar)
    const topic = new sns.Topic(this, 'AlarmTopic', { displayName: `Workshops ${cfg.envName} alarms` });
    topic.addSubscription(new subs.EmailSubscription(cfg.alertEmail));
    const notify = new cwActions.SnsAction(topic);

    const alarm = (id: string, alarmProps: Omit<cloudwatch.AlarmProps, 'alarmName'>) => {
      const a = new cloudwatch.Alarm(this, id, {
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        ...alarmProps,
        alarmName: `workshops-${cfg.envName}-${id}`,
      });
      a.addAlarmAction(notify);
      return a;
    };

    // Suma de una métrica sobre varias funciones (máx. 10 por alarma)
    const sumOf = (label: string, fns: Record<string, lambda.IFunction>,
      metric: (f: lambda.IFunction) => cloudwatch.IMetric) => {
      const entries = Object.values(fns);
      return new cloudwatch.MathExpression({
        label,
        period: FIVE_MIN,
        expression: entries.map((_, i) => `m${i}`).join(' + '),
        usingMetrics: Object.fromEntries(entries.map((f, i) => [`m${i}`, metric(f)])),
      });
    };
    const errors = (f: lambda.IFunction) => f.metricErrors({ period: FIVE_MIN, statistic: 'Sum' });
    const throttles = (f: lambda.IFunction) => f.metricThrottles({ period: FIVE_MIN, statistic: 'Sum' });
    const GTE = cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD;

    const alarms = [
      alarm('api-5xx', {
        alarmDescription: 'La API devolvió errores 5XX',
        metric: api.metricServerError({ period: FIVE_MIN, statistic: 'Sum' }),
        threshold: 1, comparisonOperator: GTE, evaluationPeriods: 1,
      }),
      alarm('api-latency-p95', {
        alarmDescription: 'Latencia p95 de la API mayor a 2 s durante 15 min',
        metric: api.metricLatency({ period: FIVE_MIN, statistic: 'p95' }),
        threshold: 2000, evaluationPeriods: 3,
      }),
      alarm('lambda-api-errors', {
        alarmDescription: 'Errores en Lambdas de la API',
        metric: sumOf('Errores API', props.apiFunctions, errors),
        threshold: 1, comparisonOperator: GTE, evaluationPeriods: 1,
      }),
      alarm('lambda-events-errors', {
        alarmDescription: 'Errores en Lambdas de eventos (notificaciones/recordatorios)',
        metric: sumOf('Errores eventos', props.eventFunctions, errors),
        threshold: 1, comparisonOperator: GTE, evaluationPeriods: 1,
      }),
      alarm('lambda-throttles', {
        alarmDescription: 'Lambdas de la API limitadas (throttled)',
        metric: sumOf('Throttles', props.apiFunctions, throttles),
        threshold: 1, comparisonOperator: GTE, evaluationPeriods: 1,
      }),
      alarm('register-duration-p95', {
        alarmDescription: 'La inscripción tarda más de 3 s (p95)',
        metric: props.apiFunctions.Register.metricDuration({ period: FIVE_MIN, statistic: 'p95' }),
        threshold: 3000, evaluationPeriods: 3,
      }),
      alarm('notifications-dlq', {
        alarmDescription: 'Hay notificaciones fallidas en la DLQ',
        metric: dlq.metricApproximateNumberOfMessagesVisible({ period: FIVE_MIN, statistic: 'Maximum' }),
        threshold: 1, comparisonOperator: GTE, evaluationPeriods: 1,
      }),
    ];

    // Dashboard
    const allFns = { ...props.apiFunctions, ...props.eventFunctions };
    const dashboard = new cloudwatch.Dashboard(this, 'Dashboard', {
      dashboardName: `workshops-${cfg.envName}`,
      defaultInterval: Duration.hours(3),
    });
    dashboard.addWidgets(
      new cloudwatch.TextWidget({
        markdown: `# Workshops (${cfg.envName})\nTráfico, latencia, errores, DynamoDB y notificaciones.`,
        width: 24, height: 2,
      }),
    );
    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'API: peticiones por segundo (TPS)', width: 8,
        left: [new cloudwatch.MathExpression({
          expression: 'requests / PERIOD(requests)', label: 'TPS', period: Duration.minutes(1),
          usingMetrics: { requests: api.metricCount({ period: Duration.minutes(1), statistic: 'Sum' }) },
        })],
      }),
      new cloudwatch.GraphWidget({
        title: 'API: latencia (ms)', width: 8,
        left: [
          api.metricLatency({ statistic: 'p50', label: 'p50' }),
          api.metricLatency({ statistic: 'p95', label: 'p95' }),
          api.metricLatency({ statistic: 'p99', label: 'p99' }),
        ],
      }),
      new cloudwatch.GraphWidget({
        title: 'API: errores', width: 8,
        left: [
          api.metricClientError({ statistic: 'Sum', label: '4XX' }),
          api.metricServerError({ statistic: 'Sum', label: '5XX' }),
        ],
      }),
    );
    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Lambda: errores por función', width: 8,
        left: Object.entries(allFns).map(([n, f]) => f.metricErrors({ statistic: 'Sum', label: n })),
      }),
      new cloudwatch.GraphWidget({
        title: 'Lambda: duración p95 (ms)', width: 8,
        left: Object.entries(allFns).map(([n, f]) => f.metricDuration({ statistic: 'p95', label: n })),
      }),
      new cloudwatch.GraphWidget({
        title: 'DynamoDB: capacidad consumida', width: 8,
        left: [
          table.metricConsumedReadCapacityUnits({ statistic: 'Sum', label: 'Lectura (RCU)' }),
          table.metricConsumedWriteCapacityUnits({ statistic: 'Sum', label: 'Escritura (WCU)' }),
        ],
      }),
    );
    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'DLQ de notificaciones', width: 8,
        left: [dlq.metricApproximateNumberOfMessagesVisible({ label: 'Mensajes' })],
      }),
      new cloudwatch.AlarmStatusWidget({ title: 'Estado de alarmas', alarms, width: 16 }),
    );
  }
}
