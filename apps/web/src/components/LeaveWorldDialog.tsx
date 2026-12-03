'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { SATCHEL_SLOTS, type EquipmentSlot, type InventorySlot } from '@ashen/game-core';
import type { GameRuntime } from '../game/runtime';
import { canLeave, dismissError, freeSlotCount, itemNameOf, packBlock, PACK_STAY_NOTE, retryable, sameSource, slotStack, slotView, type SourceRef } from '../game/satchel';
import { nextTrapIndex } from '../lib/focusTrap';
import { useStore } from '../lib/store';
import { ItemGlyph } from './ItemGlyph';
import { SatchelIcon, SatchelSlotCell } from './SatchelSlotCell';
import styles from './LeaveWorldDialog.module.css';

interface Candidate {
  source: SourceRef;
  stack: InventorySlot;
  where: string;
}

const EQUIPMENT_LABEL: Readonly<Record<EquipmentSlot, string>> = { main_hand: 'Equipped, main hand', body: 'Equipped, body' };

/**
 * Leave world (02 §18): pick up to 4 whole stacks to carry in the account satchel, then leave or stay.
 * Select an item, then Pack or an empty satchel slot (no drag needed). Each pack is its own command, pending until the server confirms;
 * Leave is held back until none is pending. The server decides everything; this only names slots.
 */
export function LeaveWorldDialog({ runtime, onLeave, onClose }: { runtime: GameRuntime; onLeave: () => Promise<void>; onClose: () => void }) {
  const hud = useStore(runtime.hud);
  const satchel = useStore(runtime.satchel);
  const idBase = useId();
  const root = useRef<HTMLDivElement>(null);
  const stay = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState<SourceRef | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const previous = useRef(satchel.pending);

  const dead = hud.respawnIn !== null;
  const candidates: Candidate[] = [
    ...(['main_hand', 'body'] as const).flatMap((slot): Candidate[] => {
      const stack = hud.equipment[slot];
      return stack ? [{ source: { kind: 'equipment', slot }, stack, where: EQUIPMENT_LABEL[slot] }] : [];
    }),
    ...hud.inventory.slots.flatMap((stack, slot): Candidate[] => (stack ? [{ source: { kind: 'inventory', slot }, stack, where: `Bag slot ${slot + 1}` }] : [])),
  ];
  const chosen = selected ? (candidates.find((c) => sameSource(c.source, selected)) ?? null) : null;
  const free = freeSlotCount(satchel);
  const ready = canLeave(satchel);
  const retryId = retryable(satchel);

  // the item left the bag (packed): drop the selection
  useEffect(() => {
    if (selected && !chosen) setSelected(null);
  }, [selected, chosen]);

  // a transfer that settled without an error was confirmed by the server
  useEffect(() => {
    const gone = previous.current.filter((p) => !satchel.pending.some((q) => q.commandId === p.commandId));
    previous.current = satchel.pending;
    const finished = gone.find((p) => p.direction === 'pack');
    if (finished && satchel.error === null) setDone(`Packed ${itemNameOf(finished.stack)}`);
  }, [satchel.pending, satchel.error]);

  // Esc backs out one step (selection, then the dialog); Tab stays inside. Handled at document level so Settings never sees it.
  // the parent re-renders on every ack and hands over a new onClose: keep it in a ref so the mount effect below runs once
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const leavingRef = useRef(leaving);
  leavingRef.current = leaving;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  useEffect(() => {
    runtime.satchel.set(dismissError);
    stay.current?.focus();
    const items = (): HTMLElement[] => [...(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        if (leavingRef.current) return;
        if (selectedRef.current) setSelected(null);
        else onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      e.preventDefault();
      const list = items();
      list[nextTrapIndex(list.length, list.indexOf(document.activeElement as HTMLElement), e.shiftKey)]?.focus();
    };
    const onFocusIn = (e: FocusEvent): void => {
      if (root.current && e.target instanceof Node && !root.current.contains(e.target)) (items()[0] ?? stay.current)?.focus();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [runtime]);

  const pick = (c: Candidate): void => {
    setDone(null);
    runtime.satchel.set(dismissError);
    const block = packBlock(c.stack);
    if (block) {
      setSelected(null);
      setRefusal(`${itemNameOf(c.stack)} cannot be packed. ${block.text}.`);
      return;
    }
    setRefusal(null);
    setSelected(selected && sameSource(selected, c.source) ? null : c.source);
  };

  const pack = (satchelSlot: number | null): void => {
    if (!chosen || !runtime.satchelOps) return;
    setRefusal(null);
    setDone(null);
    runtime.satchelOps.pack(chosen.source, chosen.stack, satchelSlot);
    setSelected(null);
    // the clicked control may disappear with the packed item: keep keyboard focus inside the dialog
    root.current?.focus();
  };

  const onSatchelSlot = (index: number): void => {
    if (slotView(satchel, index) !== 'empty') return;
    if (!chosen) {
      setRefusal('Pick an item from your bag first, then choose a satchel slot.');
      return;
    }
    pack(index);
  };

  const leave = (): void => {
    if (!ready) return;
    setLeaving(true);
    void onLeave();
  };

  const statusLines = [
    ...satchel.pending.map((p) => `${p.direction === 'pack' ? 'Packing' : 'Unpacking'} ${itemNameOf(p.stack)}…`),
    ...(done && satchel.pending.length === 0 ? [done] : []),
  ];

  return (
    <div className={styles.backdrop} data-testid="leave-dialog-backdrop">
      <div ref={root} tabIndex={-1} className={styles.dialog} role="alertdialog" aria-modal="true" aria-labelledby={`${idBase}-title`} aria-describedby={`${idBase}-text`} data-testid="leave-dialog">
        <div className={styles.header}>
          <SatchelIcon file="satchel" size={32} />
          <h3 id={`${idBase}-title`} className={styles.title}>
            Leave this world?
          </h3>
        </div>

        <div className={styles.body}>
          <p id={`${idBase}-text`} className={styles.text}>
            Your bag is kept. You will return at your checkpoint, and your seat opens for someone else while you are away.
            {dead ? ' You can pack while you are down.' : ''}
          </p>
          <p className={styles.text}>
            Carry up to {SATCHEL_SLOTS} whole stacks to another world in your satchel. {PACK_STAY_NOTE}
          </p>

          <section aria-label="Satchel" className={styles.section}>
            <h4 className={styles.sectionTitle}>
              Satchel <span className={styles.count}>{free} of {SATCHEL_SLOTS} slots free</span>
            </h4>
            <div className={styles.row}>
              {Array.from({ length: SATCHEL_SLOTS }, (_, i) => {
                const view = slotView(satchel, i);
                const target = view === 'empty' && chosen !== null;
                return <SatchelSlotCell key={i} index={i} stack={slotStack(satchel, i)} view={view} onClick={() => onSatchelSlot(i)} unavailable={view !== 'empty'} hint={view === 'empty' ? (target ? 'Choose to pack here' : undefined) : view === 'filled' ? 'Already packed, stays in the satchel' : undefined} />;
              })}
            </div>
          </section>

          <section aria-label="Your items" className={styles.section}>
            <h4 className={styles.sectionTitle}>
              Your items <span className={styles.count}>{chosen ? `Selected: ${itemNameOf(chosen.stack)}` : 'Tap an item to select it'}</span>
            </h4>
            {candidates.length === 0 ? (
              <p className={styles.empty}>Nothing carried. Nothing to pack.</p>
            ) : (
              <div className={styles.grid} role="group" aria-label="Items you can pack">
                {candidates.map((c) => {
                  const block = packBlock(c.stack);
                  const isSelected = selected !== null && sameSource(selected, c.source);
                  const name = itemNameOf(c.stack);
                  return (
                    <button
                      key={`${c.source.kind}-${c.source.slot}`}
                      type="button"
                      className={`${styles.item} ${isSelected ? styles.selected : ''}`}
                      aria-pressed={isSelected}
                      aria-disabled={block ? true : undefined}
                      aria-label={`${c.where}: ${name}${c.stack.quantity > 1 ? `, ${c.stack.quantity}` : ''}${block ? `. Cannot pack: ${block.text}` : ''}`}
                      onClick={() => pick(c)}
                      data-testid={`pack-item-${c.source.kind}-${c.source.slot}`}
                      data-packable={block ? 'no' : 'yes'}
                    >
                      <ItemGlyph slot={c.stack} size={48} />
                      {c.source.kind === 'equipment' && (
                        <span className={styles.worn} aria-hidden="true">
                          worn
                        </span>
                      )}
                      {block && (
                        <span className={styles.badge} aria-hidden="true">
                          <SatchelIcon file="not_packable" size={14} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            {candidates.some((c) => packBlock(c.stack)) && <p className={styles.hint}>Items with a slash badge cannot be packed. Select one to see why.</p>}
          </section>

          <div className={styles.actions}>
            <button type="button" className={styles.pack} disabled={!chosen || free === 0} onClick={() => pack(null)} data-testid="pack-button">
              {chosen ? `Pack ${itemNameOf(chosen.stack)}` : 'Pack'}
            </button>
            {free === 0 && <span className={styles.hint}>The satchel is full.</span>}
          </div>

          <div className={styles.status} role="status" aria-live="polite" data-testid="satchel-status">
            {statusLines.map((l) => (
              <p key={l} className={styles.line}>
                {l}
              </p>
            ))}
          </div>
          {refusal && (
            <p className={styles.error} role="alert" data-testid="satchel-refusal">
              {refusal}
            </p>
          )}
          {satchel.error && (
            <p className={styles.error} role="alert" data-testid="satchel-error">
              Could not pack: {satchel.error.text}.
              {retryId && (
                <>
                  {' '}
                  <button type="button" className={styles.link} onClick={() => runtime.satchelOps?.retry(retryId)}>
                    Try again
                  </button>
                </>
              )}
            </p>
          )}
        </div>

        <div className={styles.footer}>
          <button ref={stay} type="button" className={styles.stay} disabled={leaving} onClick={onClose} data-testid="leave-world-stay">
            Stay
          </button>
          <button type="button" className={styles.leave} disabled={leaving || !ready} onClick={leave} data-testid="leave-world-confirm">
            {leaving ? 'Leaving…' : ready ? 'Leave world' : 'Waiting for the satchel…'}
          </button>
        </div>
      </div>
    </div>
  );
}
