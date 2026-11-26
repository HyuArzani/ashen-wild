'use client';

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { InventorySlot } from '@ashen/game-core';
import type { GameRuntime } from '../game/runtime';
import { useStore } from '../lib/store';
import { ItemGlyph, itemTooltipLines } from './ItemGlyph';
import styles from './Hotbar.module.css';

const LONG_PRESS_MS = 500;

/** Hover/focus tooltip plus long-press for touch. Shared by Hotbar and InventoryPanel. */
export function useLongPress(onLongPress: () => void, onCancel: () => void) {
  const timer = useRef<number | null>(null);
  const clear = (): void => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };
  useEffect(() => clear, []);
  return {
    onPointerDown: (e: ReactPointerEvent): void => {
      onCancel();
      if (e.pointerType === 'mouse') return;
      clear();
      timer.current = window.setTimeout(onLongPress, LONG_PRESS_MS);
    },
    onPointerUp: clear,
    onPointerCancel: clear,
    onPointerLeave: clear,
  };
}

export function SlotTooltip({ slot }: { slot: InventorySlot }) {
  const lines = itemTooltipLines(slot);
  return (
    <span className={styles.tooltip} role="tooltip">
      {lines.map((line, i) => (
        <span key={i} className={i === 0 ? styles.tooltipTitle : styles.tooltipLine}>
          {line}
        </span>
      ))}
    </span>
  );
}

export function slotLabel(slot: InventorySlot | null, index: number): string {
  if (!slot) return `empty slot ${index + 1}`;
  const name = itemTooltipLines(slot)[0] ?? slot.itemId;
  return slot.quantity > 1 ? `${name}, ${slot.quantity}` : name;
}

function HotbarSlot({ runtime, index, slot, active }: { runtime: GameRuntime; index: number; slot: InventorySlot | null; active: boolean }) {
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const press = useLongPress(
    () => setPinned(true),
    () => setPinned(false),
  );
  useEffect(() => {
    if (!pinned) return;
    const close = (): void => setPinned(false);
    window.addEventListener('pointerdown', close, { capture: true });
    return () => window.removeEventListener('pointerdown', close, { capture: true });
  }, [pinned]);
  const showTip = slot !== null && (hover || pinned);
  return (
    <button
      type="button"
      className={styles.slot}
      aria-label={`Hotbar ${index + 1}: ${slotLabel(slot, index)}`}
      aria-pressed={active}
      onClick={() => runtime.submit({ type: 'hotbar:select', slot: index })}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      {...press}
    >
      <span className={styles.key} aria-hidden="true">
        {index + 1}
      </span>
      <ItemGlyph slot={slot} size={44} active={active} />
      {showTip && slot && <SlotTooltip slot={slot} />}
    </button>
  );
}

/** Five quick slots (02 §8) plus a Bag button. Slot entries index into inventory slots. */
export function Hotbar({ runtime }: { runtime: GameRuntime }) {
  const hud = useStore(runtime.hud);
  const ui = useStore(runtime.ui);
  const { slots, hotbar } = hud.inventory;
  const count = Math.max(5, hotbar.length);
  return (
    <div className={styles.bar} role="toolbar" aria-label="Hotbar">
      {Array.from({ length: count }, (_, i) => {
        const ref = hotbar[i] ?? null;
        const slot = ref === null ? null : (slots[ref] ?? null);
        return <HotbarSlot key={i} runtime={runtime} index={i} slot={slot} active={i === hud.activeHotbar} />;
      })}
      <button type="button" className={styles.bag} onClick={() => runtime.submit({ type: 'item:use', hotbarSlot: hud.activeHotbar })} aria-label="Use selected item">
        Use
      </button>
      <button type="button" className={styles.bag} onClick={runtime.toggleInventory} aria-pressed={ui.inventoryOpen} aria-label="Open inventory">
        Bag
      </button>
    </div>
  );
}
