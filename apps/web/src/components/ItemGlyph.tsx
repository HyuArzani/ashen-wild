'use client';

import type { InventorySlot } from '@ashen/game-core';
import { ITEM_BY_ID, type ItemCategory, type ItemDefinition } from '@ashen/game-data';
import { formatRemaining } from '../game/status';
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

/** Per-item tints for the M13 biome resources and goods (art handoff colours), so the new stacks read apart at a glance beyond their category tint. */
export const ITEM_TINT: Readonly<Record<string, string>> = {
  reed: '#7a8456',
  bog_iron: '#b4653f',
  frost_lichen: '#b9c294',
  ice_crystal: '#a9c7d2',
  ember_ore: '#d9b96c',
  obsidian: '#5e5870',
  reinforced_pickaxe: '#8299a3',
  warming_stew: '#c0714f',
};

/** Dark text on the pale tints so the code stays readable. */
const DARK_CODE = new Set(['frost_lichen', 'ice_crystal', 'ember_ore']);

/** M14 items that have drawn icons (art handoff); everything else keeps the tinted code. The image sits over the code and hides itself if it fails to load. */
export const ITEM_ART: Readonly<Record<string, string>> = {
  relic_thorn: 'relics', relic_verdant: 'relics', relic_mire: 'relics', relic_rime: 'relics', relic_ember: 'relics', warden_heart: 'relics',
  gloam_silk: 'resources', salt_iron: 'resources', colossus_core: 'resources', wyrm_scale: 'resources', rime_shard: 'resources',
  night_lens: 'accessories',
  tide_cleaver: 'weapons', matriarch_tusk: 'weapons', stalker_fang: 'weapons', ash_brand: 'weapons',
};

export const itemArtUrl = (itemId: string): string | null => (ITEM_ART[itemId] ? `/assets/items/${ITEM_ART[itemId]}/${itemId}.svg` : null);

export function itemTint(itemId: string, category: ItemCategory): string {
  return ITEM_TINT[itemId] ?? CATEGORY_TINT[category];
}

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
  if (def.grantsStatus) lines.push(`Grants ${def.grantsStatus.status === 'poison_ward' ? 'poison ward' : 'warmth'} for ${formatRemaining(def.grantsStatus.durationSeconds)}`);
  return lines;
}

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function ItemGlyph({ slot, size = 48, active = false, satchel = false }: { slot: InventorySlot | null; size?: number; active?: boolean; satchel?: boolean }) {
  const def = slot ? itemDefinition(slot.itemId) : null;
  const tint = def ? itemTint(def.id, def.category) : undefined;
  const durabilityPct = slot && slot.durability !== undefined && def?.durability ? Math.max(0, Math.min(1, slot.durability / def.durability)) : null;
  return (
    <span className={`${styles.frame} ${active ? styles.active : ''} ${satchel ? styles.satchel : ''}`} style={{ width: size, height: size }} aria-hidden="true">
      {slot && (
        <span className={styles.icon} style={{ background: tint }}>
          <span className={styles.code} style={def && DARK_CODE.has(def.id) ? { color: '#20232b', textShadow: 'none' } : undefined}>
            {def ? abbreviate(def.name) : '??'}
          </span>
          {slot && itemArtUrl(slot.itemId) && (
            // eslint-disable-next-line @next/next/no-img-element -- fixed-size SVG masters
            <img className={styles.art} src={itemArtUrl(slot.itemId) ?? ''} alt="" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
          )}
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
