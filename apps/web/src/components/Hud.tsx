'use client';

import { useEffect, useRef, useState } from 'react';
import { detectTouchDevice } from '../lib/settings';
import type { GameRuntime } from '../game/runtime';
import { keyLabel } from '../lib/keybindings';
import type { SatchelSlots } from '@ashen/game-core';
import { satchelIsEmpty, satchelSignature, shouldHintUnpack } from '../game/satchel';
import { STATUS_ICON_URL } from '../game/assets';
import { visibleChips, type StatusChip } from '../game/status';
import { useStore } from '../lib/store';
import { SatchelIcon } from './SatchelSlotCell';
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

/** Status chips: icon, words and (for timed buffs) the time left, so no state is carried by colour alone. Debuffs carry a "!" and a solid border. */
function StatusChips({ chips }: { chips: readonly StatusChip[] }) {
  if (chips.length === 0) return null;
  return (
    <ul className={styles.chips} aria-label="Status" data-testid="status-chips">
      {chips.map((c) => (
        <li key={c.id} className={`${styles.chip} ${c.kind === 'debuff' ? styles.chipDebuff : styles.chipBuff}`} title={c.detail} data-status={c.id}>
          {/* eslint-disable-next-line @next/next/no-img-element -- fixed-size SVG masters, no optimisation wanted */}
          <img className={styles.chipIcon} src={STATUS_ICON_URL[c.icon]} alt="" width={18} height={18} aria-hidden="true" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
          {c.kind === 'debuff' && <span className={styles.chipMark} aria-hidden="true">!</span>}
          <span>{c.text}</span>
          <span className={styles.srOnly}>. {c.detail}</span>
        </li>
      ))}
    </ul>
  );
}

const HINT_KEY = 'ashen.satchelHint';

function readHinted(): string | null {
  try {
    return globalThis.localStorage?.getItem(HINT_KEY) ?? null;
  } catch {
    return null;
  }
}

function writeHinted(signature: string): void {
  try {
    globalThis.localStorage?.setItem(HINT_KEY, signature);
  } catch {
    // storage unavailable: the in-memory ref still keeps it to once per visit
  }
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
  const satchel = useStore(runtime.satchel);
  const [touch, setTouch] = useState(false);
  const hinted = useRef<string | null>(readHinted());
  const hintChecked = useRef(false);
  useEffect(() => {
    setTouch(settings.showTouchControls ?? detectTouchDevice());
  }, [settings.showTouchControls]);
  const alive = hud.respawnIn === null;
  const unpackOffer = satchel.available && hud.atCheckpoint && alive && !satchelIsEmpty(satchel.slots);
  // one gentle toast per distinct satchel content (remembered in this browser), for a player who joined with something packed and stands at a checkpoint; never an auto-opened modal.
  // What counts is the satchel at the moment of joining: packing something later in the same visit must not announce itself.
  const joinSlots = useRef<SatchelSlots | null>(null);
  if (joinSlots.current === null && satchel.available) joinSlots.current = satchel.slots;
  useEffect(() => {
    const slots = joinSlots.current;
    if (!hud.ready || hintChecked.current || !slots) return;
    const signature = satchelSignature(slots);
    if (!shouldHintUnpack({ lastHinted: hinted.current, signature, inRange: hud.atCheckpoint, satchelEmpty: satchelIsEmpty(slots), alive })) {
      // joined empty (or already hinted for this content): nothing to announce this visit
      if (satchelIsEmpty(slots) || hinted.current === signature) hintChecked.current = true;
      return;
    }
    hintChecked.current = true;
    hinted.current = signature;
    writeHinted(signature);
    runtime.toast(touch ? 'Your satchel has items. Tap Unpack here to take them out.' : `Your satchel has items. Press ${keyLabel(settings.keyBindings.satchel)} to unpack them here.`, 'info');
  }, [hud.ready, hud.atCheckpoint, alive, touch, settings.keyBindings.satchel, runtime]);
  return (
    <div className={styles.layer}>
      <div className={styles.topLeft}>
        <Bar label="Health" value={hud.vitals.health} max={100} tone="health" />
        <Bar label="Hunger" value={hud.vitals.hunger} max={100} tone="hunger" />
        <Bar label="Stamina" value={hud.vitals.stamina} max={100} tone="stamina" />
      </div>
      <div className={styles.chipRow}>
        <StatusChips chips={visibleChips(hud.statuses, alive)} />
      </div>
      {visibleChips(hud.statuses, alive).some((s) => s.id === 'chilled') && <div className={styles.chillVeil} aria-hidden="true" data-testid="chill-veil" />}
      <div className={styles.topRight}>
        <button type="button" className={styles.iconButton} onClick={runtime.toggleCrafting} aria-pressed={ui.craftingOpen}>
          Craft
        </button>
        {satchel.available && (
          <button type="button" className={`${styles.iconButton} ${styles.satchelButton}`} onClick={runtime.toggleSatchel} aria-pressed={ui.satchelOpen} data-testid="satchel-button" data-offer={unpackOffer ? 'unpack' : 'view'}>
            <SatchelIcon file={unpackOffer ? 'unpack_here' : 'satchel'} size={24} />
            {unpackOffer ? 'Unpack here' : 'Satchel'}
          </button>
        )}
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
