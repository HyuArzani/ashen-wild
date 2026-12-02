import { getAuthService } from '@ashen/accounts';
import { GuestRequestSchema } from '@ashen/protocol';
import { clientAddress, errorResponse, guarded, jsonResponse, readBody, withSessionCookie } from '../../_lib/http';

export const POST = guarded(async (req) => {
  const body = await readBody(req, GuestRequestSchema);
  if (!body.ok) return body.response;
  const result = await (await getAuthService()).guest(clientAddress(req));
  if (!result.ok) return errorResponse(result.code, result.message);
  return withSessionCookie(req, jsonResponse({ user: result.user }, 201), result.token);
});
