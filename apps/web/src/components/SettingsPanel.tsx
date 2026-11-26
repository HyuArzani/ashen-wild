'use client';

import { useEffect, useId } from 'react';
import type { GameRuntime } from '../game/runtime';
import { saveSettings, type AudioSettings, type Settings } from '../lib/settings';
import { useStore } from '../lib/store';
import styles from './SettingsPanel.module.css';

/** Audio and control settings shell (06 M1). Audio sliders are persisted; no sounds play yet. */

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

export function SettingsPanel({ runtime }: { runtime: GameRuntime }) {
  const settings = useStore(runtime.settings);
  const idBase = useId();

  const apply = (next: Settings): void => {
    runtime.settings.set(next);
    saveSettings(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') runtime.toggleSettings();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runtime]);

  const pct = (v: number): string => `${Math.round(v * 100)}%`;
  const touchMode = settings.showTouchControls === null ? 'auto' : settings.showTouchControls ? 'on' : 'off';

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

        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>Audio</h3>
          {AUDIO_CHANNELS.map((c) => (
            <Slider key={c.key} id={`${idBase}-audio-${c.key}`} label={c.label} hint={c.hint} value={settings.audio[c.key]} min={0} max={1} step={0.01} format={pct} onChange={(v) => apply({ ...settings, audio: { ...settings.audio, [c.key]: v } })} />
          ))}
          <p className={styles.note}>Audio is a settings shell for now. Levels are saved but no sounds play yet.</p>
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

        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>Accessibility</h3>
          <div className={styles.row}>
            <label htmlFor={`${idBase}-reduced-motion`} className={styles.rowLabel}>
              <span>Reduced motion</span>
              <span className={styles.hint}>Less camera shake and screen flash</span>
            </label>
            <input id={`${idBase}-reduced-motion`} type="checkbox" className={styles.checkbox} checked={settings.reducedMotion} onChange={(e) => apply({ ...settings, reducedMotion: e.target.checked })} />
          </div>
        </section>

        <p className={styles.note}>Online worlds keep running while this panel is open. Only the host can end the session.</p>
      </div>
    </div>
  );
}
