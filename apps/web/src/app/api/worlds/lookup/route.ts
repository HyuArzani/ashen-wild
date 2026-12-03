import { getDirectoryService } from '@ashen/accounts';
import { LookupWorldRequestSchema } from '@ashen/protocol';
import { guarded, jsonResponse, readBody, worldErrorResponse } from '../../_lib/http';
import { sessionUserFromRequest } from '../../_lib/session';

/** POST /api/worlds/lookup: resolves a private world's 6-character code to its row. */
export const POST = guarded(async (req) => {
  const user = await sessionUserFromRequest(req);
  if (!user) return worldErrorResponse('unauthenticated', 'sign in first');
  const body = await readBody(req, LookupWorldRequestSchema);
  if (!body.ok) return body.response;
  const result = await (await getDirectoryService()).lookup(user, body.value);
  if (!result.ok) return worldErrorResponse(result.code, result.message);
  return jsonResponse({ world: result.world });
});
