'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { AuthUser } from '@ashen/protocol';
import type { GameRuntime } from '../game/runtime';
import { BINDING_ACTIONS, BINDING_LABELS, DEFAULT_BINDINGS, isBindableCode, isBindingConflict, keyLabel, rebind, type BindingAction } from '../lib/keybindings';
import { UI_SCALE_MAX, UI_SCALE_MIN, saveSettings, type AudioSettings, type Settings } from '../lib/settings';
import { useStore } from '../lib/store';
import { AccountPanel } from './AccountPanel';
import styles from './SettingsPanel.module.css';

/** Audio, interface, accessibility and control settings (02 §15). Everything persists to localStorage. */

const AUDIO_CHANNELS: readonly { key: keyof AudioSettings; label: string; hint: string }[] = [
  { key: 'master', label: 'Master', hint: 'Overall volume' },
  { key: 'music', label: 'Music', hint: 'Exploration and danger themes' },
  { key: 'ambience', label: 'Ambience', hint: 'Island and weather loops' },
  { key: 'effects', label: 'Effects', hint: 'Gather, craft, combat, UI' },
];

function Slider({ id, label, hint, value, min, max, step, format, onChange }: { id: string; label: string; hint?: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <div className={styles.row}>
      <label htmlFor={id} className={styles.rowLabel}>
        <span>{label}</span>
        {hint ? <span className={styles.hint}>{hint}</span> : null}
      </label>
      <div className={styles.control}>
        <input id={id} type="range" className={styles.range} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
        <output htmlFor={id} className={styles.value}>
          {format(value)}
        </output>
      </div>
    </div>
  );
}

function Toggle({ id, label, hint, checked, onChange }: { id: string; label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className={styles.row}>
      <label htmlFor={id} className={styles.rowLabel}>
        <span>{label}</span>
        <span className={styles.hint}>{hint}</span>
      </label>
      <div className={styles.control}>
        <span className={styles.value} aria-hidden="true">
          {checked ? 'On' : 'Off'}
        </span>
        <input id={id} type="checkbox" className={styles.checkbox} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      </div>
    </div>
  );
}

/** One remappable action: shows the key, captures the next physical key press, warns on conflicts (swap). */
interface BindingRowProps {
  action: BindingAction;
  settings: Settings;
  apply: (next: Settings) => void;
  capturing: BindingAction | null;
  setCapturing: (a: BindingAction | null) => void;
  /** Conflict / rejection note for this row; owned by the panel so reset and later captures clear it. */
  warning: string | null;
  setWarning: (note: { action: BindingAction; text: string } | null) => void;
}

function BindingRow({ action, settings, apply, capturing, setCapturing, warning, setWarning }: BindingRowProps) {
  const code = settings.keyBindings[action];
  const isCapturing = capturing === action;

  useEffect(() => {
    if (!isCapturing) return;
    const onKey = (e: KeyboardEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setCapturing(null);
        return;
      }
      if (!isBindableCode(e.code)) {
        setWarning({ action, text: `${keyLabel(e.code)} cannot be bound.` });
        return;
      }
      const conflict = isBindingConflict(settings.keyBindings, action, e.code);
      setWarning(conflict ? { action, text: `${keyLabel(e.code)} was ${BINDING_LABELS[conflict]}; it now uses ${keyLabel(code)}.` } : null);
      apply({ ...settings, keyBindings: rebind(settings.keyBindings, action, e.code) });
      setCapturing(null);
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [isCapturing, action, settings, apply, code, setCapturing, setWarning]);

  const custom = code !== DEFAULT_BINDINGS[action];
  return (
    <div className={styles.row} data-binding={action}>
      <span className={styles.rowLabel}>
        <span>{BINDING_LABELS[action]}</span>
        {warning ? (
          <span className={styles.warning} role="status">
            {warning}
          </span>
        ) : custom ? (
          <span className={styles.hint}>Default {keyLabel(DEFAULT_BINDINGS[action])}</span>
        ) : null}
      </span>
      <div className={styles.control}>
        <kbd className={styles.key} aria-label={`${BINDING_LABELS[action]} key`}>
          {keyLabel(code)}
        </kbd>
        <button type="button" className={`${styles.capture} ${isCapturing ? styles.capturing : ''}`} onClick={() => setCapturing(isCapturing ? null : action)} aria-pressed={isCapturing}>
          {isCapturing ? 'Press a key… (Esc cancels)' : 'Press a key'}
        </button>
      </div>
    </div>
  );
}

/** Leave world: explains what is kept, then lets the server free the seat before the directory loads. Esc cancels the confirm only. */
function LeaveWorld({ onLeave }: { onLeave: () => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const stay = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!confirming) return;
    stay.current?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      if (!leaving) {
        setConfirming(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [confirming, leaving]);

  const confirm = (): void => {
    setLeaving(true);
    void onLeave();
  };

  return (
    <section className={styles.section} aria-label="World" data-testid="leave-world">
      <h3 className={styles.sectionTitle}>World</h3>
      {confirming ? (
        <div className={styles.confirm} role="alertdialog" aria-labelledby={titleId} aria-describedby={`${titleId}-text`}>
          <p id={titleId} className={styles.confirmTitle}>
            Leave this world?
          </p>
          <p id={`${titleId}-text`} className={styles.note}>
            Your bag is kept. You will return at your checkpoint, and your seat opens for someone else while you are away.
          </p>
          <div className={styles.confirmActions}>
            <button ref={stay} type="button" className={styles.reset} disabled={leaving} onClick={() => setConfirming(false)}>
              Stay
            </button>
            <button type="button" className={styles.danger} disabled={leaving} onClick={confirm} data-testid="leave-world-confirm">
              {leaving ? 'Leaving…' : 'Leave world'}
            </button>
          </div>
        </div>
      ) : (
        <div className={styles.row}>
          <span className={styles.rowLabel}>
            <span>Leave world</span>
            <span className={styles.hint}>Back to the world directory. Your bag is kept.</span>
          </span>
          <button ref={trigger} type="button" className={`${styles.reset} ${styles.big}`} onClick={() => setConfirming(true)} data-testid="leave-world-button">
            Leave world
          </button>
        </div>
      )}
    </section>
  );
}

export function SettingsPanel({ runtime, user: initialUser, onLeave }: { runtime: GameRuntime; user: AuthUser; onLeave?: () => Promise<void> }) {
  const [user, setUser] = useState(initialUser);
  const settings = useStore(runtime.settings);
  const connection = useStore(runtime.connection);
  const idBase = useId();
  const [capturing, setCapturing] = useState<BindingAction | null>(null);
  const [bindingNote, setBindingNote] = useState<{ action: BindingAction; text: string } | null>(null);

  const apply = (next: Settings): void => {
    runtime.settings.set(next);
    saveSettings(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && capturing === null) runtime.toggleSettings();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runtime, capturing]);

  const pct = (v: number): string => `${Math.round(v * 100)}%`;
  const touchMode = settings.showTouchControls === null ? 'auto' : settings.showTouchControls ? 'on' : 'off';
  const bindingsCustom = BINDING_ACTIONS.some((a) => settings.keyBindings[a] !== DEFAULT_BINDINGS[a]);

  return (
    <div className={styles.backdrop} role="dialog" aria-modal="true" aria-labelledby={`${idBase}-title`}>
      <div className={styles.panel}>
        <div className={styles.header}>
          <h2 id={`${idBase}-title`} className={styles.title}>
            Settings
          </h2>
          <button type="button" className={styles.close} onClick={() => runtime.toggleSettings()}>
            Close
          </button>
        </div>
        <p className={styles.liveNote} role="note">
          {connection.mode === 'online' ? 'The expedition continues while this is open. Only the host can end the session.' : 'The island keeps living while this is open.'}
        </p>

        {connection.mode === 'online' && onLeave && <LeaveWorld onLeave={onLeave} />}

        <section className={styles.section} aria-label="Account">
          <h3 className={styles.sectionTitle}>Account</h3>
          <AccountPanel user={user} onUser={setUser} />
        </section>

        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>Interface</h3>
          <Slider id={`${idBase}-ui-scale`} label="UI scale" hint="Text, HUD and panels" value={settings.uiScale} min={UI_SCALE_MIN} max={UI_SCALE_MAX} step={0.05} format={pct} onChange={(v) => apply({ ...settings, uiScale: v })} />
        </section>

        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>Accessibility</h3>
          <Toggle id={`${idBase}-reduced-motion`} label="Reduced motion" hint="Less camera shake, wobble and floating text" checked={settings.reducedMotion} onChange={(v) => apply({ ...settings, reducedMotion: v })} />
          <Toggle id={`${idBase}-reduced-flash`} label="Reduced screen flash" hint="Hit and damage flashes become outlines and text" checked={settings.reducedFlash} onChange={(v) => apply({ ...settings, reducedFlash: v })} />
          <div className={styles.row}>
            <label htmlFor={`${idBase}-interact-mode`} className={styles.rowLabel}>
              <span>Gather and interact</span>
              <span className={styles.hint}>Tap: one press starts it. Hold: keep the key or button held</span>
            </label>
            <select id={`${idBase}-interact-mode`} className={styles.select} value={settings.interactMode} onChange={(e) => apply({ ...settings, interactMode: e.target.value === 'hold' ? 'hold' : 'tap' })}>
              <option value="tap">Tap</option>
              <option value="hold">Hold</option>
            </select>
          </div>
        </section>

        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>Audio</h3>
          {AUDIO_CHANNELS.map((c) => (
            <Slider key={c.key} id={`${idBase}-audio-${c.key}`} label={c.label} hint={c.hint} value={settings.audio[c.key]} min={0} max={1} step={0.01} format={pct} onChange={(v) => apply({ ...settings, audio: { ...settings.audio, [c.key]: v } })} />
          ))}
        </section>

        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>Touch controls</h3>
          <div className={styles.row}>
            <label htmlFor={`${idBase}-touch-mode`} className={styles.rowLabel}>
              <span>Show touch controls</span>
              <span className={styles.hint}>Auto shows them on touch devices</span>
            </label>
            <select id={`${idBase}-touch-mode`} className={styles.select} value={touchMode} onChange={(e) => apply({ ...settings, showTouchControls: e.target.value === 'auto' ? null : e.target.value === 'on' })}>
              <option value="auto">Auto</option>
              <option value="on">On</option>
              <option value="off">Off</option>
            </select>
          </div>
          <Slider id={`${idBase}-touch-scale`} label="Control size" value={settings.touchScale} min={0.75} max={1.5} step={0.05} format={(v) => `${v.toFixed(2)}x`} onChange={(v) => apply({ ...settings, touchScale: v })} />
          <Slider id={`${idBase}-touch-opacity`} label="Control opacity" value={settings.touchOpacity} min={0.2} max={1} step={0.05} format={pct} onChange={(v) => apply({ ...settings, touchOpacity: v })} />
        </section>

        <section className={styles.section} aria-label="Controls">
          <div className={styles.sectionHeader}>
            <h3 className={styles.sectionTitle}>Controls (desktop)</h3>
            <button
              type="button"
              className={styles.reset}
              disabled={!bindingsCustom}
              onClick={() => {
                setBindingNote(null);
                apply({ ...settings, keyBindings: { ...DEFAULT_BINDINGS } });
              }}
            >
              Reset to defaults
            </button>
          </div>
          <p className={styles.note}>Arrow keys always move. Esc is always back. F uses the selected hotbar item. Binding a key already in use swaps the two actions.</p>
          {BINDING_ACTIONS.map((action) => (
            <BindingRow key={action} action={action} settings={settings} apply={apply} capturing={capturing} setCapturing={setCapturing} warning={bindingNote?.action === action ? bindingNote.text : null} setWarning={setBindingNote} />
          ))}
        </section>
      </div>
    </div>
  );
}
