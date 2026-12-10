import { CfnOutput, Duration, RemovalPolicy, Stack, StackProps } from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as scheduler from 'aws-cdk-lib/aws-scheduler';
import * as schedulerTargets from 'aws-cdk-lib/aws-scheduler-targets';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { Construct } from 'constructs';
import { EnvConfig } from './config';
import { AppFunction } from './constructs/app-function';

export interface EventsStackProps extends StackProps {
  cfg: EnvConfig;
  table: dynamodb.ITable;
}

export class EventsStack extends Stack {
  public readonly bus: events.EventBus;
  public readonly dlq: sqs.Queue;
  public readonly functions: Record<string, lambda.IFunction>;

  constructor(scope: Construct, id: string, props: EventsStackProps) {
    super(scope, id, props);
    const { cfg, table } = props;

    // 1) Bus propio de la aplicación + archivo de 7 días (permite "replay" de eventos)
    this.bus = new events.EventBus(this, 'Bus', { eventBusName: `workshops-${cfg.envName}` });
    this.bus.archive('Archive', {
      archiveName: `workshops-${cfg.envName}-archive`,
      eventPattern: { account: [this.account] },
      retention: Duration.days(7),
    });

    // 2) Copia de TODOS los eventos a CloudWatch Logs (auditoría y demo)
    const eventsLog = new logs.LogGroup(this, 'EventsLog', {
      logGroupName: `/aws/events/workshops-${cfg.envName}`,
      retention: cfg.logRetention,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    new events.Rule(this, 'LogAllEvents', {
      eventBus: this.bus,
      description: 'Copia todos los eventos de la app a CloudWatch Logs',
      eventPattern: { source: events.Match.prefix('workshops') },
      targets: [new targets.CloudWatchLogGroup(eventsLog)],
    });

    // 3) DLQ para notificaciones que fallan tras los reintentos
    this.dlq = new sqs.Queue(this, 'NotificationsDlq', {
      queueName: `workshops-${cfg.envName}-notifications-dlq`,
      retentionPeriod: Duration.days(14),
      enforceSSL: true,
    });

    // 4) Lambda de notificaciones
    const notify = new AppFunction(this, 'Notify', {
      cfg,
      entry: 'notify.ts',
      timeout: Duration.seconds(30),
      environment: { TABLE_NAME: table.tableName, SENDER_EMAIL: cfg.senderEmail, TIME_ZONE: cfg.timeZone },
      retryAttempts: 2,           // reintentos de la invocación asíncrona
      deadLetterQueue: this.dlq,  // si se agotan → DLQ
    });
    table.grantReadData(notify);
    notify.addToRolePolicy(new iam.PolicyStatement({
      sid: 'SendEmailWithSes',
      actions: ['ses:SendEmail'],
      // En sandbox SES valida permisos sobre remitente Y destinatarios (identidades de esta cuenta)
      resources: [`arn:aws:ses:${this.region}:${this.account}:identity/*`],
    }));

    new events.Rule(this, 'NotifyRule', {
      eventBus: this.bus,
      description: 'Envía correos ante inscripciones, recordatorios y cancelaciones',
      eventPattern: {
        source: ['workshops.api', 'workshops.scheduler'],
        detailType: ['STUDENT_REGISTERED', 'WORKSHOP_REMINDER', 'WORKSHOP_CANCELLED'],
      },
      targets: [new targets.LambdaFunction(notify, {
        retryAttempts: 4,                 // política de reintentos de EventBridge
        maxEventAge: Duration.hours(2),
        deadLetterQueue: this.dlq,        // si EventBridge no logra entregar → DLQ
      })],
    });

    // 5) Recordatorios: Scheduler cada hora → Lambda Reminder
    const reminder = new AppFunction(this, 'Reminder', {
      cfg,
      entry: 'reminder.ts',
      timeout: Duration.seconds(30),
      environment: { TABLE_NAME: table.tableName, EVENT_BUS_NAME: this.bus.eventBusName },
    });
    table.grantReadData(reminder);
    this.bus.grantPutEventsTo(reminder);

    new scheduler.Schedule(this, 'ReminderSchedule', {
      scheduleName: `workshops-${cfg.envName}-reminders`,
      description: 'Cada hora busca talleres que empiezan en 24 h',
      schedule: scheduler.ScheduleExpression.rate(Duration.hours(1)),
      target: new schedulerTargets.LambdaInvoke(reminder, {
        retryAttempts: 3,
        maxEventAge: Duration.hours(1),
        deadLetterQueue: this.dlq,
      }),
    });

    this.functions = { Notify: notify, Reminder: reminder };

    new CfnOutput(this, 'EventBusName', { value: this.bus.eventBusName });
    new CfnOutput(this, 'DlqUrl', { value: this.dlq.queueUrl });
    new CfnOutput(this, 'NotifyFunctionName', { value: notify.functionName });
    new CfnOutput(this, 'ReminderFunctionName', { value: reminder.functionName });
  }
}
