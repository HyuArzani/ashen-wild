import { redirect } from 'next/navigation';
import { getSessionUser } from '@/app/api/_lib/session';
import { SignInCard } from '../components/SignInCard';
import { noticeText } from '../lib/notices';

export const metadata = { title: 'Ashen Wilds — Sign in' };

/** Root route is the sign-in page; a signed-in visitor goes straight to /home. */
export default async function SignInPage({ searchParams }: { searchParams: Promise<{ notice?: string | string[] }> }) {
  if (await getSessionUser()) redirect('/home');
  const { notice } = await searchParams;
  return <SignInCard notice={noticeText(Array.isArray(notice) ? notice[0] : notice)} />;
}
