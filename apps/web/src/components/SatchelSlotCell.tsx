'use client';

import type { InventorySlot } from '@ashen/game-core';
import { satchelSlotLabel, type SlotView } from '../game/satchel';
import { ItemGlyph } from './ItemGlyph';
import styles from './SatchelSlotCell.module.css';

export const SATCHEL_ICON_ROOT = '/assets/ui/satchel';

/** Decorative satchel art; the text beside it carries the meaning. A missing file collapses and the box keeps its size. */
export function SatchelIcon({ file, size }: { file: 'satchel' | 'satchel_small' | 'slot_empty' | 'not_packable' | 'unpack_here'; size: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- fixed-size SVG masters, no optimisation wanted
    <img
      className={styles.icon}
      src={`${SATCHEL_ICON_ROOT}/${file}.svg`}
      alt=""
      width={size}
      height={size}
      aria-hidden="true"
      onError={(e) => {
        e.currentTarget.style.visibility = 'hidden';
      }}
    />
  );
}

interface Props {
  index: number;
  stack: InventorySlot | null;
  view: SlotView;
  size?: number;
  /** Interactive cell (a button); omit for a read-only thumbnail. */
  onClick?: () => void;
  /** Interactive but not usable right now: stays focusable so its reason can be read. */
  unavailable?: boolean;
  /** Extra words appended to the accessible name ("choose to pack here"). */
  hint?: string;
}

/** One satchel slot: leather frame, the stack or the empty glyph, and a pending cue that is text as well as dimming. */
export function SatchelSlotCell({ index, stack, view, size = 52, onClick, unavailable = false, hint }: Props) {
  const label = `${satchelSlotLabel(index, stack, view)}${hint ? `. ${hint}` : ''}`;
  const body = (
    <>
      {stack ? <ItemGlyph slot={stack} size={size} satchel /> : <span className={styles.empty} style={{ width: size, height: size }} aria-hidden="true"><SatchelIcon file="slot_empty" size={size - 4} /></span>}
      {view === 'pending' && (
        <span className={styles.pending} aria-hidden="true">
          …
        </span>
      )}
    </>
  );
  const cls = `${styles.cell} ${view === 'pending' ? styles.dim : ''}`;
  if (!onClick) {
    return (
      <span className={cls} role="img" aria-label={label} data-testid={`satchel-slot-${index}`} data-view={view}>
        {body}
      </span>
    );
  }
  return (
    <button type="button" className={`${cls} ${styles.button}`} aria-label={label} aria-disabled={unavailable || undefined} onClick={onClick} data-testid={`satchel-slot-${index}`} data-view={view}>
      {body}
    </button>
  );
}
