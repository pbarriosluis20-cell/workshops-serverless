import { randomUUID } from 'crypto';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { z } from 'zod';
import { requireAdmin } from '../shared/auth';
import { ddb, TABLE } from '../shared/ddb';
import { handle, HttpError, json, parseBody, pathId } from '../shared/http';
import { getWorkshopOr404, workshopKey } from '../shared/workshop';

// IMPORTANTE: este cliente NO se instrumenta con X-Ray (la cabecera de traza quedaría
// firmada y el navegador no podría usar la URL). Además se desactiva el checksum
// automático, que rompe las URLs prefirmadas de subida.
const s3 = new S3Client({ requestChecksumCalculation: 'WHEN_REQUIRED' });
const BUCKET = process.env.ASSETS_BUCKET ?? '';
const URL_TTL_SECONDS = 300;

const UploadSchema = z.object({
  contentType: z.enum(['application/pdf', 'image/png', 'image/jpeg']).default('application/pdf'),
});

export const handler = handle(async (event) => {
  const id = pathId(event);

  // POST /api/workshops/{id}/brochure/upload-url  (admin) → URL para SUBIR
  if (event.httpMethod === 'POST') {
    requireAdmin(event);
    await getWorkshopOr404(id);
    const { contentType } = UploadSchema.parse(event.body ? parseBody(event) : {});
    const key = `brochures/${id}/${randomUUID()}`;

    const uploadUrl = await getSignedUrl(
      s3,
      new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: contentType }),
      { expiresIn: URL_TTL_SECONDS },
    );
    await ddb.send(new UpdateCommand({
      TableName: TABLE,
      Key: workshopKey(id),
      UpdateExpression: 'SET #brochureKey = :key, #updatedAt = :now',
      ExpressionAttributeNames: { '#brochureKey': 'brochureKey', '#updatedAt': 'updatedAt' },
      ExpressionAttributeValues: { ':key': key, ':now': new Date().toISOString() },
    }));
    return json(event, 201, { uploadUrl, key, expiresIn: URL_TTL_SECONDS });
  }

  // GET /api/workshops/{id}/brochure  (público) → URL para DESCARGAR
  const workshop = await getWorkshopOr404(id);
  if (!workshop.brochureKey) throw new HttpError(404, 'Not Found', 'Este taller no tiene brochure');
  const url = await getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: BUCKET, Key: String(workshop.brochureKey) }),
    { expiresIn: URL_TTL_SECONDS },
  );
  return json(event, 200, { url, expiresIn: URL_TTL_SECONDS }, { 'Cache-Control': 'no-store' });
});
