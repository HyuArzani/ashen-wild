import { getDirectoryService } from '@ashen/accounts';
import { CreateWorldRequestSchema, ListWorldsQuerySchema } from '@ashen/protocol';
import { guarded, jsonResponse, readBody, worldErrorResponse } from '../_lib/http';
import { sessionUserFromRequest } from '../_lib/session';

/** GET /api/worlds?tab=all|mine&cursor=&q= (contract: packages/protocol/src/worlds.ts) */
export const GET = guarded(async (req) => {
  const user = await sessionUserFromRequest(req);
  if (!user) return worldErrorResponse('unauthenticated', 'sign in first');
  const params = new URL(req.url).searchParams;
  const query = ListWorldsQuerySchema.safeParse({
    tab: params.get('tab') ?? undefined,
    cursor: params.get('cursor') || undefined,
    q: params.get('q') || undefined,
  });
  if (!query.success) return worldErrorResponse('invalid_input', query.error.issues[0]?.message ?? 'invalid query');
  return jsonResponse(await (await getDirectoryService()).list(user, query.data));
});

/** POST /api/worlds */
export const POST = guarded(async (req) => {
  const user = await sessionUserFromRequest(req);
  if (!user) return worldErrorResponse('unauthenticated', 'sign in first');
  const body = await readBody(req, CreateWorldRequestSchema);
  if (!body.ok) return body.response;
  const result = await (await getDirectoryService()).create(user, body.value);
  if (!result.ok) return worldErrorResponse(result.code, result.message);
  return jsonResponse({ world: result.world }, 201);
});
