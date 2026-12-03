import { getDirectoryService } from '@ashen/accounts';
import { JoinWorldRequestSchema } from '@ashen/protocol';
import { guarded, jsonResponse, readBody, worldErrorResponse } from '../../../_lib/http';
import { sessionUserFromRequest } from '../../../_lib/session';

/** POST /api/worlds/:id/join: ban, private code and capacity checks, then records membership. */
export const POST = guarded(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const user = await sessionUserFromRequest(req);
  if (!user) return worldErrorResponse('unauthenticated', 'sign in first');
  const body = await readBody(req, JoinWorldRequestSchema);
  if (!body.ok) return body.response;
  const { id } = await ctx.params;
  const result = await (await getDirectoryService()).join(user, id, body.value);
  if (!result.ok) return worldErrorResponse(result.code, result.message);
  return jsonResponse({ world: result.world, member: result.member });
});
