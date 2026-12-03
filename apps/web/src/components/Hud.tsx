'use client';

import { useEffect, useState } from 'react';
import { detectTouchDevice } from '../lib/settings';
import type { GameRuntime } from '../game/runtime';
import { keyLabel } from '../lib/keybindings';
import { useStore } from '../lib/store';
import styles from './Hud.module.css';

const FACING_LABEL: Record<string, string> = { n: 'N', ne: 'NE', e: 'E', se: 'SE', s: 'S', sw: 'SW', w: 'W', nw: 'NW' };

/** Below this fraction a bar is "low": striped fill plus a text marker, so colour is never the only cue (02 §15). */
const LOW_FRACTION = 0.25;

function Bar({ label, value, max, tone }: { label: string; value: number; max: number; tone: 'health' | 'hunger' | 'stamina' }) {
  const pct = Math.round((value / max) * 100);
  const low = value / max <= LOW_FRACTION;
  return (
    <div className={`${styles.bar} ${low ? styles.barLow : ''}`} role="meter" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={max} aria-valuetext={`${Math.round(value)} of ${max}${low ? ', low' : ''}`}>
      <span className={styles.barLabel}>{label}</span>
      <span className={styles.track}>
        <span className={`${styles.fill} ${styles[tone]}`} style={{ width: `${pct}%` }} />
      </span>
      <span className={styles.barValue}>
        {low ? <span className={styles.lowMark}>!</span> : null}
        {Math.round(value)}
      </span>
    </div>
  );
}

interface HudProps {
  runtime: GameRuntime;
  /** Re-creates the session after a failed start (save unreadable, server unreachable). */
  onRetry?: () => void;
}

export function Hud({ runtime, onRetry }: HudProps) {
  const hud = useStore(runtime.hud);
  const settings = useStore(runtime.settings);
  const ui = useStore(runtime.ui);
  const connection = useStore(runtime.connection);
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    setTouch(settings.showTouchControls ?? detectTouchDevice());
  }, [settings.showTouchControls]);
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
              {touch ? <span className={styles.touchHint}>Tap Interact:</span> : <kbd>{keyLabel(settings.keyBindings.interact)}</kbd>} {hud.prompt.name}
              {hud.prompt.blocked ? <span className={styles.promptNote}> · {hud.prompt.blocked}</span> : hud.prompt.tool ? <span className={styles.promptNote}> · with {hud.prompt.tool}</span> : null}
            </>
          )}
        </div>
      )}
      <div className={styles.debug} aria-hidden="true">
        {hud.islandName} · seed {hud.seed} · tile {hud.tile.tx},{hud.tile.ty} · {FACING_LABEL[hud.facing]} · {hud.anim} · map {Math.round(hud.discovered * 100)}% · {hud.fps} fps
      </div>
      {!hud.ready && !ui.error && (
        <div className={styles.overlay} role="status" aria-live="polite" aria-busy="true">
          <span className={styles.spinner} aria-hidden="true" />
          <p>Charting the island…</p>
          {connection.mode === 'online' && <p className={styles.overlayHint}>{connection.status === 'connecting' ? 'Connecting to the server…' : 'Joining the expedition…'}</p>}
        </div>
      )}
      {ui.error && (
        <div className={styles.overlay} role="alert">
          <p className={styles.errorTitle}>The expedition could not start.</p>
          <p className={styles.errorText}>{ui.error}</p>
          <div className={styles.overlayActions}>
            {onRetry && (
              <button type="button" className={styles.overlayButton} onClick={onRetry}>
                Retry
              </button>
            )}
            <a className={`${styles.overlayButton} ${styles.overlayLink}`} href="/home">
              Back to menu
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
