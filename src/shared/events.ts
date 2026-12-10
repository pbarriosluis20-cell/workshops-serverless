import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';
import { tracer } from './observability';

const eventBridge = tracer.captureAWSv3Client(new EventBridgeClient({}));

export type DetailType =
  | 'WORKSHOP_CREATED'
  | 'WORKSHOP_UPDATED'
  | 'WORKSHOP_CANCELLED'
  | 'STUDENT_REGISTERED'
  | 'WORKSHOP_REMINDER';

export interface AppEvent {
  detailType: DetailType;
  detail: Record<string, unknown>;
}

/** Publica hasta 10 eventos en el bus de la app. Lanza error si alguno falla. */
export async function publish(events: AppEvent[], source = 'workshops.api'): Promise<void> {
  if (events.length === 0) return;
  const res = await eventBridge.send(new PutEventsCommand({
    Entries: events.map((e) => ({
      EventBusName: process.env.EVENT_BUS_NAME,
      Source: source,
      DetailType: e.detailType,
      Detail: JSON.stringify(e.detail),
    })),
  }));
  if (res.FailedEntryCount) {
    throw new Error(`EventBridge rechazó ${res.FailedEntryCount} evento(s)`);
  }
}
