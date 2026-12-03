'use client';

import type { InventorySlot } from '@ashen/game-core';
import { ITEM_BY_ID, type ItemCategory, type ItemDefinition } from '@ashen/game-data';
import styles from './ItemGlyph.module.css';

/** Placeholder item art: a tinted square with a two-letter code (03 §10 slot frame). */

const CATEGORY_TINT: Readonly<Record<ItemCategory, string>> = {
  resource: '#80614c',
  food: '#9c3b4a',
  ingredient: '#89916a',
  crafting: '#b6a477',
  rare: '#d9b96c',
  tool: '#8299a3',
  weapon: '#453d48',
  armor: '#52634a',
  consumable: '#89916a',
  kit: '#b6a477',
};

export function itemDefinition(itemId: string): ItemDefinition | null {
  return itemId in ITEM_BY_ID ? ITEM_BY_ID[itemId as keyof typeof ITEM_BY_ID] : null;
}

export function abbreviate(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  const first = words[0] ?? '';
  const second = words[1];
  const code = second ? `${first[0] ?? ''}${second[0] ?? ''}` : first.slice(0, 2);
  return code.toUpperCase();
}

export function itemTooltipLines(slot: InventorySlot): string[] {
  const def = itemDefinition(slot.itemId);
  if (!def) return [slot.itemId, `x${slot.quantity}`];
  const lines = [def.name, def.description];
  if (slot.durability !== undefined && def.durability !== undefined) lines.push(`Durability ${slot.durability}/${def.durability}`);
  else lines.push(`${capitalize(def.category)} · ${slot.quantity}/${def.stackSize}`);
  if (def.tool) lines.push(`Tool: ${def.tool.kind} tier ${def.tool.tier}`);
  if (def.food) lines.push(`Food: +${def.food.hunger} hunger, +${def.food.health} health`);
  return lines;
}

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function ItemGlyph({ slot, size = 48, active = false, satchel = false }: { slot: InventorySlot | null; size?: number; active?: boolean; satchel?: boolean }) {
  const def = slot ? itemDefinition(slot.itemId) : null;
  const tint = def ? CATEGORY_TINT[def.category] : undefined;
  const durabilityPct = slot && slot.durability !== undefined && def?.durability ? Math.max(0, Math.min(1, slot.durability / def.durability)) : null;
  return (
    <span className={`${styles.frame} ${active ? styles.active : ''} ${satchel ? styles.satchel : ''}`} style={{ width: size, height: size }} aria-hidden="true">
      {slot && (
        <span className={styles.icon} style={{ background: tint }}>
          <span className={styles.code}>{def ? abbreviate(def.name) : '??'}</span>
          {slot.quantity > 1 && <span className={styles.quantity}>{slot.quantity}</span>}
          {durabilityPct !== null && (
            <span className={styles.durability}>
              <span className={styles.durabilityFill} style={{ width: `${Math.round(durabilityPct * 100)}%` }} />
            </span>
          )}
        </span>
      )}
    </span>
  );
}
