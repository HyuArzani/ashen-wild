import { getAuthService } from '@ashen/accounts';
import { NextResponse } from 'next/server';
import { clearSessionCookie, guarded } from '../../_lib/http';
import { sessionTokenFromRequest } from '../../_lib/session';

export const POST = guarded(async (req) => {
  const token = sessionTokenFromRequest(req);
  if (token) await (await getAuthService()).logout(token);
  return clearSessionCookie(req, new NextResponse(null, { status: 204 }));
});
