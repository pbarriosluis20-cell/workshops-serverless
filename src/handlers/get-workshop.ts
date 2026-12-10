import { handle, json, pathId } from '../shared/http';
import { getWorkshopOr404, toPublic } from '../shared/workshop';

export const handler = handle(async (event) => {
  const workshop = await getWorkshopOr404(pathId(event));
  return json(event, 200, toPublic(workshop), { 'Cache-Control': 'public, max-age=30' });
});
