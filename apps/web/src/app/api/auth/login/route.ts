import { getAuthService } from '@ashen/accounts';
import { LoginRequestSchema } from '@ashen/protocol';
import { errorResponse, guarded, jsonResponse, readBody, withSessionCookie } from '../../_lib/http';

export const POST = guarded(async (req) => {
  const body = await readBody(req, LoginRequestSchema);
  if (!body.ok) return body.response;
  const result = await (await getAuthService()).login(body.value);
  if (!result.ok) return errorResponse(result.code, result.message);
  return withSessionCookie(req, jsonResponse({ user: result.user }), result.token);
});
