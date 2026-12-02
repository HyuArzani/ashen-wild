import { getAuthService } from '@ashen/accounts';
import { RegisterRequestSchema } from '@ashen/protocol';
import { errorResponse, guarded, jsonResponse, readBody, withSessionCookie } from '../../_lib/http';

export const POST = guarded(async (req) => {
  const body = await readBody(req, RegisterRequestSchema);
  if (!body.ok) return body.response;
  const result = await (await getAuthService()).register(body.value);
  if (!result.ok) return errorResponse(result.code, result.message);
  return withSessionCookie(req, jsonResponse({ user: result.user }, 201), result.token);
});
