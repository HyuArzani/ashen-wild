import { Suspense } from 'react';
import { PlayLoader } from '../../components/PlayLoader';

export const metadata = { title: 'Ashen Wilds — Expedition' };

export default function PlayPage() {
  return (
    <Suspense fallback={null}>
      <PlayLoader />
    </Suspense>
  );
}
