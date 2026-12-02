import { getAuthService } from '@ashen/accounts';
import { errorResponse, guarded, jsonResponse } from '../../_lib/http';
import { sessionUserFromRequest } from '../../_lib/session';

export const POST = guarded(async (req) => {
  const user = await sessionUserFromRequest(req);
  if (!user) return errorResponse('unauthenticated', 'sign in first');
  const result = await (await getAuthService()).issueTicket(user.id);
  if (!result.ok) return errorResponse(result.code, result.message);
  return jsonResponse({ ticket: result.ticket, expiresAt: result.expiresAt });
});
