import { getAuthService, getSatchelReader } from '@ashen/accounts';
import { clearSessionCookie, errorResponse, guarded, jsonResponse, withSessionCookie } from '../_lib/http';
import { sessionTokenFromRequest } from '../_lib/session';

/** M12: the directory header's data, `{ user, satchel }`. The web app only reads the satchel; the game server writes it. */
export const GET = guarded(async (req) => {
  const token = sessionTokenFromRequest(req);
  const found = token ? await (await getAuthService()).resolve(token) : null;
  if (!token || !found) return clearSessionCookie(req, errorResponse('unauthenticated', 'not signed in'));
  const slots = await (await getSatchelReader()).readSatchel(found.user.id);
  const res = jsonResponse({ user: found.user, satchel: { slots } });
  return found.refreshed ? withSessionCookie(req, res, token) : res;
});
