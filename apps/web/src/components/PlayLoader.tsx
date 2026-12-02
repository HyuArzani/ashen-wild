'use client';

import dynamic from 'next/dynamic';
import type { AuthUser } from '@ashen/protocol';

/** Phaser needs the DOM; skip server rendering for the whole play surface to avoid canvas hydration errors. */
const PlayClient = dynamic(() => import('./PlayClient'), {
  ssr: false,
  loading: () => <p style={{ padding: 24, color: '#8299a3' }}>Loading the Ashen Wilds…</p>,
});

export function PlayLoader({ user }: { user: AuthUser }) {
  return <PlayClient user={user} />;
}
