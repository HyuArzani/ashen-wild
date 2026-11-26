'use client';

import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';
import type { InventorySlot, MoveTarget } from '@ashen/game-core';
import type { GameRuntime } from '../game/runtime';
import { useStore } from '../lib/store';
import { ItemGlyph } from './ItemGlyph';
import { SlotTooltip, slotLabel, useLongPress } from './Hotbar';
import styles from './InventoryPanel.module.css';

type Selection = MoveTarget | null;

function Cell({ target, slot, selected, onPick, label }: { target: MoveTarget; slot: InventorySlot | null; selected: boolean; onPick: (t: MoveTarget, half: boolean) => void; label: string }) {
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
      className={`${styles.cell} ${selected ? styles.selected : ''}`}
      aria-label={label}
      aria-pressed={selected}
      onClick={(e: ReactMouseEvent) => onPick(target, e.shiftKey)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      {...press}
    >
      {target.kind === 'hotbar' && (
        <span className={styles.key} aria-hidden="true">
          {target.slot + 1}
        </span>
      )}
      <ItemGlyph slot={slot} size={52} />
      {showTip && slot && <SlotTooltip slot={slot} />}
    </button>
  );
}

const same = (a: MoveTarget, b: MoveTarget): boolean => a.kind === b.kind && a.slot === b.slot;

/** Slot-based inventory with tap-to-select, tap-to-move (02 §8). Moves are requests; the simulation decides. */
export function InventoryPanel({ runtime }: { runtime: GameRuntime }) {
  const hud = useStore(runtime.hud);
  const { slots, hotbar } = hud.inventory;
  const [selection, setSelection] = useState<Selection>(null);
  const [split, setSplit] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') runtime.toggleInventory();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runtime]);

  const resolve = (t: MoveTarget): InventorySlot | null => {
    if (t.kind === 'inventory') return slots[t.slot] ?? null;
    const ref = hotbar[t.slot] ?? null;
    return ref === null ? null : (slots[ref] ?? null);
  };

  const pick = (target: MoveTarget, shift: boolean): void => {
    if (selection === null) {
      if (resolve(target) !== null) setSelection(target);
      return;
    }
    if (same(selection, target)) {
      setSelection(null);
      return;
    }
    const source = resolve(selection);
    const useHalf = (split || shift) && selection.kind === 'inventory' && target.kind === 'inventory' && source !== null && source.quantity > 1;
    runtime.submit({ type: 'inventory:move', from: selection, to: target, quantity: useHalf ? Math.floor(source.quantity / 2) : null });
    setSelection(null);
  };

  const used = slots.filter((s) => s !== null).length;
  const empty = used === 0;

  return (
    <div className={styles.backdrop}>
      <div className={styles.panel} role="dialog" aria-modal="true" aria-label="Inventory">
        <div className={styles.header}>
          <h2 className={styles.title}>Inventory</h2>
          <span className={styles.count}>
            {used} / {slots.length} slots used
          </span>
          <button type="button" className={`${styles.toggle} ${split ? styles.toggleOn : ''}`} onClick={() => setSplit((v) => !v)} aria-pressed={split}>
            Split
          </button>
          <button type="button" className={styles.close} onClick={runtime.toggleInventory}>
            Close
          </button>
        </div>
        <p className={styles.hint}>{selection ? 'Tap a slot to move or swap. Tap again to cancel.' : 'Tap an item to pick it up. Split moves half a stack.'}</p>
        {empty && <p className={styles.empty}>Nothing carried yet. Walk up to a bush, branch or rock and press Interact to gather.</p>}
        <div className={styles.grid} role="group" aria-label="Carried items">
          {slots.map((slot, i) => {
            const target: MoveTarget = { kind: 'inventory', slot: i };
            return <Cell key={i} target={target} slot={slot} selected={selection !== null && same(selection, target)} onPick={pick} label={slotLabel(slot, i)} />;
          })}
        </div>
        <div className={styles.hotbarRow} role="group" aria-label="Hotbar assignments">
          {hotbar.map((ref, k) => {
            const target: MoveTarget = { kind: 'hotbar', slot: k };
            const slot = ref === null ? null : (slots[ref] ?? null);
            return <Cell key={k} target={target} slot={slot} selected={selection !== null && same(selection, target)} onPick={pick} label={`Hotbar ${k + 1}: ${slotLabel(slot, k)}`} />;
          })}
        </div>
      </div>
    </div>
  );
}
