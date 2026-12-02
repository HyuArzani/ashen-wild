import { Suspense } from 'react';
import { requireSessionUser } from '@/app/api/_lib/session';
import { PlayLoader } from '../../components/PlayLoader';

export const metadata = { title: 'Ashen Wilds — Expedition' };

export default async function PlayPage() {
  const user = await requireSessionUser();
  return (
    <Suspense fallback={null}>
      <PlayLoader user={user} />
    </Suspense>
  );
}
