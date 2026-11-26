'use client';

import type { DayPhase } from '@ashen/game-core';
import type { GameRuntime } from '../game/runtime';
import { useStore } from '../lib/store';
import styles from './ClockWidget.module.css';

const PHASE: Record<DayPhase, { glyph: string; label: string }> = {
  dawn: { glyph: '☼', label: 'Dawn' },
  day: { glyph: '☀', label: 'Day' },
  dusk: { glyph: '☾', label: 'Dusk' },
  night: { glyph: '☽', label: 'Night' },
};

function mmss(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Day/time readout with a dusk warning (02 §2). Phase is always named in text, never colour alone. */
export function ClockWidget({ runtime }: { runtime: GameRuntime }) {
  const hud = useStore(runtime.hud);
  if (!hud.ready) return null;
  const phase = PHASE[hud.phase];
  return (
    <div className={`${styles.pill} ${hud.phase === 'night' ? styles.night : ''} ${hud.phase === 'dusk' ? styles.dusk : ''}`} role="status" aria-live="off" aria-label={`${hud.clockText}, ${phase.label}`}>
      <span className={styles.time}>{hud.clockText}</span>
      <span className={styles.phase}>
        <span aria-hidden="true">{phase.glyph}</span> {phase.label}
      </span>
      {hud.phase === 'dusk' && hud.duskCountdown !== null && <span className={styles.warning}>Night in {mmss(hud.duskCountdown)}</span>}
      {hud.skillPoints > 0 && <span className={styles.sp}>SP {hud.skillPoints}</span>}
    </div>
  );
}
