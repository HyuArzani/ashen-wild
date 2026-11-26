'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { ActionName, GameRuntime } from '../game/runtime';
import { useStore } from '../lib/store';
import styles from './TouchControls.module.css';

/** Virtual joystick plus contextual action buttons for touch devices (04 §8). */

const DEAD_ZONE = 0.1;

interface ActionButton {
  name: Exclude<ActionName, 'map'>;
  label: string;
  glyph: string;
  primary?: boolean;
}

const ACTIONS: readonly ActionButton[] = [
  { name: 'ability', label: 'Ability', glyph: '✦' },
  { name: 'attack', label: 'Attack', glyph: '⚔', primary: true },
  { name: 'interact', label: 'Interact', glyph: '✋' },
  { name: 'dodge', label: 'Dodge', glyph: '↷' },
  { name: 'craft', label: 'Craft', glyph: '⚒' },
];

function Joystick({ runtime }: { runtime: GameRuntime }) {
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const pointerId = useRef<number | null>(null);

  const setKnob = (x: number, y: number): void => {
    const base = baseRef.current;
    const knob = knobRef.current;
    if (!base || !knob) return;
    const r = base.clientWidth / 2;
    knob.style.transform = `translate(${x * r * 0.6}px, ${y * r * 0.6}px)`;
  };

  const update = useCallback(
    (clientX: number, clientY: number): void => {
      const base = baseRef.current;
      if (!base) return;
      const rect = base.getBoundingClientRect();
      const r = rect.width / 2;
      let x = (clientX - (rect.left + r)) / r;
      let y = (clientY - (rect.top + r)) / r;
      const len = Math.hypot(x, y);
      if (len < DEAD_ZONE) {
        x = 0;
        y = 0;
      } else if (len > 1) {
        x /= len;
        y /= len;
      }
      setKnob(x, y);
      runtime.setTouchMove(x, y);
    },
    [runtime],
  );

  const release = useCallback((): void => {
    pointerId.current = null;
    setKnob(0, 0);
    runtime.setTouchMove(0, 0);
  }, [runtime]);

  const onDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (pointerId.current !== null) return;
    pointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    update(e.clientX, e.clientY);
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.pointerId !== pointerId.current) return;
    update(e.clientX, e.clientY);
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.pointerId !== pointerId.current) return;
    release();
  };

  useEffect(() => release, [release]);

  return (
    <div ref={baseRef} className={styles.joystick} role="slider" aria-label="Move" aria-valuetext="joystick" tabIndex={-1} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div ref={knobRef} className={styles.knob} />
      <div className={styles.joystickLabel}>Move</div>
    </div>
  );
}

function ActionButtonView({ runtime, action }: { runtime: GameRuntime; action: ActionButton }) {
  const [held, setHeld] = useState(false);
  const down = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setHeld(true);
    runtime.press(action.name);
  };
  const up = (): void => {
    if (!held) return;
    setHeld(false);
    runtime.release(action.name);
  };
  return (
    <button
      type="button"
      className={`${styles.button} ${action.primary ? styles.buttonPrimary : ''} ${held ? styles.buttonHeld : ''}`}
      aria-label={action.label}
      aria-pressed={held}
      onPointerDown={down}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={up}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span className={styles.glyph} aria-hidden="true">
        {action.glyph}
      </span>
      <span>{action.label}</span>
    </button>
  );
}

/** `hidden` while a panel is open: the controls never sit under or over a sheet (README mobile policy, scenario 12). */
export function TouchControls({ runtime, hidden = false }: { runtime: GameRuntime; hidden?: boolean }) {
  const settings = useStore(runtime.settings);
  const style = { '--tc-scale': settings.touchScale, '--tc-opacity': settings.touchOpacity } as CSSProperties;
  return (
    <div className={`${styles.layer} ${hidden ? styles.hidden : ''}`} style={style} data-testid="touch-controls" aria-hidden={hidden}>
      <Joystick runtime={runtime} />
      <div className={styles.actions}>
        {ACTIONS.map((a) => (
          <ActionButtonView key={a.name} runtime={runtime} action={a} />
        ))}
      </div>
    </div>
  );
}
