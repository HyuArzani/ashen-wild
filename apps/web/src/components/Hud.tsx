'use client';

import type { GameRuntime } from '../game/runtime';
import { useStore } from '../lib/store';
import styles from './Hud.module.css';

const FACING_LABEL: Record<string, string> = { n: 'N', ne: 'NE', e: 'E', se: 'SE', s: 'S', sw: 'SW', w: 'W', nw: 'NW' };

function Bar({ label, value, max, tone }: { label: string; value: number; max: number; tone: 'health' | 'hunger' | 'stamina' }) {
  const pct = Math.round((value / max) * 100);
  return (
    <div className={styles.bar} role="meter" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={max}>
      <span className={styles.barLabel}>{label}</span>
      <span className={styles.track}>
        <span className={`${styles.fill} ${styles[tone]}`} style={{ width: `${pct}%` }} />
      </span>
      <span className={styles.barValue}>{Math.round(value)}</span>
    </div>
  );
}

export function Hud({ runtime }: { runtime: GameRuntime }) {
  const hud = useStore(runtime.hud);
  const ui = useStore(runtime.ui);
  return (
    <div className={styles.layer}>
      <div className={styles.topLeft}>
        <Bar label="Health" value={hud.vitals.health} max={100} tone="health" />
        <Bar label="Hunger" value={hud.vitals.hunger} max={100} tone="hunger" />
        <Bar label="Stamina" value={hud.vitals.stamina} max={100} tone="stamina" />
      </div>
      <div className={styles.topRight}>
        <button type="button" className={styles.iconButton} onClick={runtime.toggleCrafting} aria-pressed={ui.craftingOpen}>
          Craft
        </button>
        <button type="button" className={styles.iconButton} onClick={runtime.toggleSkills} aria-pressed={ui.skillsOpen}>
          Skills{hud.skillPoints > 0 ? ` (${hud.skillPoints})` : ''}
        </button>
        <button type="button" className={styles.iconButton} onClick={runtime.toggleMap} aria-pressed={ui.mapOpen}>
          Map
        </button>
        <button type="button" className={styles.iconButton} onClick={runtime.toggleSettings} aria-pressed={ui.settingsOpen}>
          Settings
        </button>
      </div>
      {hud.prompt && (
        <div className={`${styles.prompt} ${hud.prompt.blocked ? styles.promptBlocked : ''}`} role="status">
          {hud.gatherProgress !== null ? (
            <span className={styles.progress} aria-label="Gathering">
              <span className={styles.progressFill} style={{ width: `${Math.round(hud.gatherProgress * 100)}%` }} />
              <span className={styles.progressText}>Gathering {hud.prompt.name}…</span>
            </span>
          ) : (
            <>
              <kbd>E</kbd> {hud.prompt.name}
              {hud.prompt.blocked ? <span className={styles.promptNote}> · {hud.prompt.blocked}</span> : hud.prompt.tool ? <span className={styles.promptNote}> · with {hud.prompt.tool}</span> : null}
            </>
          )}
        </div>
      )}
      <div className={styles.debug} aria-hidden="true">
        {hud.islandName} · seed {hud.seed} · tile {hud.tile.tx},{hud.tile.ty} · {FACING_LABEL[hud.facing]} · {hud.anim} · map {Math.round(hud.discovered * 100)}% · {hud.fps} fps
      </div>
      {!hud.ready && !ui.error && (
        <div className={styles.overlay} role="status" aria-live="polite">
          <p>Charting the island…</p>
        </div>
      )}
      {ui.error && (
        <div className={styles.overlay} role="alert">
          <p className={styles.errorTitle}>The expedition could not start.</p>
          <p>{ui.error}</p>
          <a href="/">Back to menu</a>
        </div>
      )}
    </div>
  );
}
