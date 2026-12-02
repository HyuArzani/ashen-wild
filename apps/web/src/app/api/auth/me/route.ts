import { getAuthService } from '@ashen/accounts';
import { ProfilePatchSchema } from '@ashen/protocol';
import { clearSessionCookie, errorResponse, guarded, jsonResponse, readBody, withSessionCookie } from '../../_lib/http';
import { sessionTokenFromRequest } from '../../_lib/session';

export const GET = guarded(async (req) => {
  const token = sessionTokenFromRequest(req);
  const found = token ? await (await getAuthService()).resolve(token) : null;
  if (!token || !found) return clearSessionCookie(req, errorResponse('unauthenticated', 'not signed in'));
  const res = jsonResponse({ user: found.user });
  // the database expiry slid, so the browser cookie slides with it
  return found.refreshed ? withSessionCookie(req, res, token) : res;
});

export const PATCH = guarded(async (req) => {
  const token = sessionTokenFromRequest(req);
  const auth = await getAuthService();
  const found = token ? await auth.resolve(token) : null;
  if (!found) return errorResponse('unauthenticated', 'not signed in');
  const body = await readBody(req, ProfilePatchSchema);
  if (!body.ok) return body.response;
  const result = await auth.updateProfile(found.user.id, body.value);
  if (!result.ok) return errorResponse(result.code, result.message);
  return jsonResponse({ user: result.user });
});
