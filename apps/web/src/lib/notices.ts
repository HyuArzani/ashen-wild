/** Notices the app can send the player to the sign-in page with (`/?notice=<key>`). */
const NOTICES: Record<string, string> = {
  signed_out: 'Your sign-in has ended. Sign in again to continue.',
};

export function noticeText(key: string | undefined): string | null {
  return key ? (NOTICES[key] ?? null) : null;
}
