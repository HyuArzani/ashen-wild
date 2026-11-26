'use client';

import { useEffect } from 'react';
import { AudioDirector } from '../game/audio/AudioDirector';
import type { GameRuntime } from '../game/runtime';

/**
 * Owns the AudioDirector for the play session. Browsers only allow audio
 * after a user gesture, so the director starts on the first pointer or key
 * input and is disposed when the client unmounts. Renders nothing.
 */
export function AudioBridge({ runtime }: { runtime: GameRuntime }) {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const director = new AudioDirector(runtime);
    const gestures = ['pointerdown', 'keydown', 'touchstart'] as const;
    const onGesture = (): void => {
      for (const g of gestures) window.removeEventListener(g, onGesture);
      director.start();
    };
    for (const g of gestures) window.addEventListener(g, onGesture, { passive: true });
    return () => {
      for (const g of gestures) window.removeEventListener(g, onGesture);
      director.dispose();
    };
  }, [runtime]);
  return null;
}
