'use client';

import { useEffect, useState } from 'react';
import type { InventorySlot } from '@ashen/game-core';
import type { GameRuntime } from '../game/runtime';
import { useStore } from '../lib/store';
import { ItemGlyph } from './ItemGlyph';
import { SlotTooltip, slotLabel, useLongPress } from './Hotbar';
import styles from './StoragePanel.module.css';

type Ref = { kind: 'inventory' | 'storage'; slot: number };

const same = (a: Ref, b: Ref): boolean => a.kind === b.kind && a.slot === b.slot;

function Cell({ target, slot, selected, onPick, label }: { target: Ref; slot: InventorySlot | null; selected: boolean; onPick: (t: Ref) => void; label: string }) {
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
      onClick={() => onPick(target)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      {...press}
    >
      <ItemGlyph slot={slot} size={48} />
      {showTip && slot && <SlotTooltip slot={slot} />}
    </button>
  );
}

/** Shared container UI (02 §9 storage). Moves are requests validated by the simulation. */
export function StoragePanel({ runtime }: { runtime: GameRuntime }) {
  const hud = useStore(runtime.hud);
  const storage = hud.storage;
  const [selection, setSelection] = useState<Ref | null>(null);

  const close = (): void => runtime.submit({ type: 'storage:close' });

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtime]);

  if (!storage) {
    return (
      <div className={styles.backdrop}>
        <div className={styles.panel} role="dialog" aria-modal="true" aria-label="Storage">
          <div className={styles.header}>
            <h2 className={styles.title}>Storage</h2>
            <button type="button" className={styles.close} onClick={close}>
              Close
            </button>
          </div>
          <p className={styles.empty}>Out of reach.</p>
        </div>
      </div>
    );
  }

  const resolve = (t: Ref): InventorySlot | null => (t.kind === 'storage' ? (storage.slots[t.slot] ?? null) : (hud.inventory.slots[t.slot] ?? null));

  const pick = (target: Ref): void => {
    if (selection === null) {
      if (resolve(target) !== null) setSelection(target);
      return;
    }
    if (same(selection, target)) {
      setSelection(null);
      return;
    }
    runtime.submit({ type: 'storage:move', structureEntityId: storage.structureEntityId, from: selection, to: target });
    setSelection(null);
  };

  const storedCount = storage.slots.filter((s) => s !== null).length;

  return (
    <div className={styles.backdrop}>
      <div className={styles.panel} role="dialog" aria-modal="true" aria-label={storage.name}>
        <div className={styles.header}>
          <h2 className={styles.title}>{storage.name}</h2>
          <span className={styles.count}>
            {storedCount} / {storage.slots.length} stored
          </span>
          <button type="button" className={styles.close} onClick={close}>
            Close
          </button>
        </div>
        <p className={styles.hint}>{selection ? 'Tap a slot to move or swap. Tap again to cancel.' : 'Tap an item, then tap where it should go.'}</p>
        <div className={styles.columns}>
          <section className={styles.column} aria-label={`${storage.name} contents`}>
            <h3 className={styles.columnTitle}>{storage.name}</h3>
            {storedCount === 0 && <p className={styles.empty}>Empty.</p>}
            <div className={styles.grid}>
              {storage.slots.map((slot, i) => {
                const target: Ref = { kind: 'storage', slot: i };
                return <Cell key={i} target={target} slot={slot} selected={selection !== null && same(selection, target)} onPick={pick} label={`Storage ${i + 1}: ${slotLabel(slot, i)}`} />;
              })}
            </div>
          </section>
          <section className={styles.column} aria-label="Your inventory">
            <h3 className={styles.columnTitle}>Inventory</h3>
            <div className={styles.grid}>
              {hud.inventory.slots.map((slot, i) => {
                const target: Ref = { kind: 'inventory', slot: i };
                return <Cell key={i} target={target} slot={slot} selected={selection !== null && same(selection, target)} onPick={pick} label={slotLabel(slot, i)} />;
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
