import { Logger } from '@aws-lambda-powertools/logger';
import { Tracer } from '@aws-lambda-powertools/tracer';

// El nombre del servicio sale de la variable POWERTOOLS_SERVICE_NAME (la define CDK).
// Logger escribe JSON estructurado en CloudWatch; Tracer envía segmentos a X-Ray.
export const logger = new Logger();
export const tracer = new Tracer();
