import type { EventBridgeEvent } from 'aws-lambda';
import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, TABLE } from '../shared/ddb';
import { logger, tracer } from '../shared/observability';

const ses = tracer.captureAWSv3Client(new SESv2Client({}));
const SENDER = process.env.SENDER_EMAIL ?? '';
const TIME_ZONE = process.env.TIME_ZONE ?? 'UTC';

interface Detail {
  workshopId: string;
  name?: string;
  startAt?: string;
  location?: string;
  email?: string;
}

const fmt = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('es', { timeZone: TIME_ZONE, dateStyle: 'full', timeStyle: 'short' }) : '';

/** Correos de todos los inscritos de un taller (PK = WORKSHOP#id, SK empieza con REG#). */
async function registrantEmails(workshopId: string): Promise<string[]> {
  const emails: string[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const res = await ddb.send(new QueryCommand({
      TableName: TABLE,
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :reg)',
      ExpressionAttributeValues: { ':pk': `WORKSHOP#${workshopId}`, ':reg': 'REG#' },
      ProjectionExpression: '#email',
      ExpressionAttributeNames: { '#email': 'email' },
      ExclusiveStartKey: startKey,
    }));
    for (const item of res.Items ?? []) if (item.email) emails.push(String(item.email));
    startKey = res.LastEvaluatedKey;
  } while (startKey);
  return emails;
}

async function sendEmail(to: string, subject: string, text: string) {
  await ses.send(new SendEmailCommand({
    FromEmailAddress: SENDER,
    Destination: { ToAddresses: [to] },
    Content: {
      Simple: {
        Subject: { Data: subject, Charset: 'UTF-8' },
        Body: { Text: { Data: text, Charset: 'UTF-8' } },
      },
    },
  }));
}

export const handler = async (event: EventBridgeEvent<string, Detail>) => {
  const type = event['detail-type'];
  const d = event.detail;
  logger.info('Evento recibido', { type, workshopId: d.workshopId });

  let recipients: string[];
  let subject: string;
  let text: string;

  switch (type) {
    case 'STUDENT_REGISTERED':
      recipients = d.email ? [d.email] : [];
      subject = `Inscripción confirmada: ${d.name}`;
      text = `¡Hola!\n\nTu inscripción al taller "${d.name}" está confirmada.\n\n` +
        `Fecha: ${fmt(d.startAt)}\nLugar: ${d.location}\n\n` +
        'Te enviaremos un recordatorio 24 horas antes.';
      break;
    case 'WORKSHOP_REMINDER':
      recipients = await registrantEmails(d.workshopId);
      subject = `Recordatorio: "${d.name}" es mañana`;
      text = `¡Hola!\n\nTe recordamos que el taller "${d.name}" empieza ${fmt(d.startAt)}.\n` +
        `Lugar: ${d.location}\n\n¡Te esperamos!`;
      break;
    case 'WORKSHOP_CANCELLED':
      recipients = await registrantEmails(d.workshopId);
      subject = `Taller cancelado: ${d.name}`;
      text = `Hola.\n\nLamentamos informarte que el taller "${d.name}" (${fmt(d.startAt)}) fue cancelado.`;
      break;
    default:
      logger.warn('Tipo de evento no soportado', { type });
      return;
  }

  let failed = 0;
  for (const to of recipients) {
    try {
      await sendEmail(to, subject, text);
    } catch (err) {
      failed++;
      logger.error('No se pudo enviar un correo', err as Error); // sin loguear el correo (dato personal)
    }
  }
  logger.info('Notificaciones procesadas', { type, total: recipients.length, failed });

  // Lanzar error hace que Lambda reintente; si sigue fallando, el evento va a la DLQ
  if (failed > 0) throw new Error(`Fallaron ${failed} de ${recipients.length} envíos`);
};
