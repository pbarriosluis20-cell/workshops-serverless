import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { z } from 'zod';
import { ddb, TABLE } from './ddb';
import { HttpError } from './http';

const isoDate = z.string().datetime({ offset: true }); // "2027-03-10T15:00:00-05:00" o "...Z"

/** Lo que el admin envía al crear/editar (validación semántica en la Lambda). */
export const WorkshopInputSchema = z
  .object({
    name: z.string().trim().min(3).max(120),
    description: z.string().trim().min(1).max(2000),
    category: z.string().trim().min(2).max(40),
    location: z.string().trim().min(2).max(200),
    startAt: isoDate,
    endAt: isoDate,
    capacity: z.number().int().min(1).max(1000),
  })
  .strict()
  .refine((w) => new Date(w.endAt) > new Date(w.startAt), {
    message: 'endAt debe ser posterior a startAt',
    path: ['endAt'],
  });

export type WorkshopInput = z.infer<typeof WorkshopInputSchema>;

/** Normaliza: fechas a ISO UTC (ordenables como texto) y categoría en minúsculas. */
export function normalize(input: WorkshopInput): WorkshopInput {
  return {
    ...input,
    category: input.category.toLowerCase(),
    startAt: new Date(input.startAt).toISOString(),
    endAt: new Date(input.endAt).toISOString(),
  };
}

export const workshopKey = (id: string) => ({ PK: `WORKSHOP#${id}`, SK: 'META' });

/** Claves de los índices: GSI1 (todos por fecha) y GSI2 (por categoría y fecha). */
export function indexKeys(w: { startAt: string; category: string }) {
  return {
    GSI1PK: 'WORKSHOP#ALL',
    GSI1SK: w.startAt,
    GSI2PK: `CATEGORY#${w.category}`,
    GSI2SK: w.startAt,
  };
}

/** Quita las claves internas antes de responder al cliente. */
export function toPublic(item: Record<string, unknown>) {
  const { PK, SK, GSI1PK, GSI1SK, GSI2PK, GSI2SK, entityType, brochureKey, ...rest } = item;
  return { ...rest, hasBrochure: Boolean(brochureKey) };
}

export async function getWorkshop(id: string) {
  const res = await ddb.send(new GetCommand({ TableName: TABLE, Key: workshopKey(id) }));
  return res.Item;
}

export async function getWorkshopOr404(id: string) {
  const item = await getWorkshop(id);
  if (!item) throw new HttpError(404, 'Not Found', `El taller ${id} no existe`);
  return item;
}
