import { getAuthService } from '@ashen/accounts';
import { UpgradeRequestSchema } from '@ashen/protocol';
import { errorResponse, guarded, jsonResponse, readBody } from '../../_lib/http';
import { sessionUserFromRequest } from '../../_lib/session';

export const POST = guarded(async (req) => {
  const user = await sessionUserFromRequest(req);
  if (!user) return errorResponse('unauthenticated', 'sign in first');
  const body = await readBody(req, UpgradeRequestSchema);
  if (!body.ok) return body.response;
  const result = await (await getAuthService()).upgrade(user.id, body.value);
  if (!result.ok) return errorResponse(result.code, result.message);
  return jsonResponse({ user: result.user });
});
