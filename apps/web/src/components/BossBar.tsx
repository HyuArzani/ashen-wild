'use client';

import { useLayoutEffect, useRef } from 'react';
import type { BossBarModel } from '../game/boss/bossView';
import type { GameRuntime } from '../game/runtime';
import { useStore } from '../lib/store';
import styles from './BossBar.module.css';

/**
 * Boss bars for every fight whose arena the player stands in (M14, 02 §20). Name, title, health and one pip per phase.
 * State is never colour alone: the current pip is filled and marked, passed pips carry a tick, a stagger shows its word,
 * an echo is named "Echo of ..." and drawn smaller.
 */
export function BossBar({ runtime }: { runtime: GameRuntime }) {
  const hud = useStore(runtime.hud);
  const bars = hud.bossBars;
  const ref = useRef<HTMLDivElement>(null);
  // The phone-portrait HUD moves down by the stack's real height (--boss-h on the UI layer), so nothing is covered whatever the font.
  const count = bars.length;
  useLayoutEffect(() => {
    const layer = ref.current?.parentElement;
    if (!layer) return;
    const el = ref.current;
    if (!el || count === 0) {
      layer.style.setProperty('--boss-h', '0px');
      return;
    }
    const apply = (): void => layer.style.setProperty('--boss-h', `${Math.ceil(el.getBoundingClientRect().height / (Number.parseFloat(getComputedStyle(layer).zoom) || 1)) + 6}px`);
    apply();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(apply);
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      layer.style.setProperty('--boss-h', '0px');
    };
  }, [count]);
  if (count === 0) return null;
  return (
    <div ref={ref} className={styles.stack} role="group" aria-label="Boss" data-testid="boss-bars">
      {bars.map((b) => (
        <Bar key={b.key} bar={b} />
      ))}
    </div>
  );
}

function Bar({ bar }: { bar: BossBarModel }) {
  const pct = Math.round(bar.fraction * 100);
  return (
    <div className={`${styles.bar} ${bar.echo ? styles.echo : ''} ${bar.staggered ? styles.staggered : ''}`} style={{ ['--accent' as string]: bar.accent }} data-testid="boss-bar" data-boss={bar.bossId} data-echo={bar.echo ? '1' : '0'} data-phase={bar.phase} data-staggered={bar.staggered ? '1' : '0'}>
      <div className={styles.head}>
        <span className={styles.name}>{bar.name}</span>
        {!bar.echo && <span className={styles.title}>{bar.title}</span>}
        {bar.staggered && <span className={styles.stagger}>Staggered</span>}
        {bar.scaled && !bar.echo && <span className={styles.scaled} title="Health scaled for a party of four or more">x1.6</span>}
      </div>
      <div className={styles.row}>
        <div className={styles.track} role="meter" aria-label={bar.name} aria-valuemin={0} aria-valuemax={bar.maxHealth} aria-valuenow={bar.health} aria-valuetext={bar.valueText}>
          <span className={styles.fill} style={{ width: `${pct}%` }} />
          <span className={styles.value}>
            {bar.health} / {bar.maxHealth}
          </span>
        </div>
        {bar.phaseCount > 1 && (
          <ol className={styles.pips} aria-label={`Phase ${bar.phase} of ${bar.phaseCount}`}>
            {bar.pips.map((p, i) => (
              <li key={`${i}-${p.state}`} className={`${styles.pip} ${styles[p.state]}`} aria-label={p.label} data-state={p.state}>
                <span aria-hidden="true">{p.state === 'done' ? '✓' : i + 1}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
