'use client';

import { useEffect } from 'react';
import { countItem } from '@ashen/game-core';
import { ITEM_BY_ID, MILESTONE_BY_ID, POI_BY_ID, RECIPE_BY_ID, STRUCTURE_BY_ID, type ItemId, type RecipeDefinition } from '@ashen/game-data';
import type { GameRuntime, RecipeView } from '../game/runtime';
import { useStore } from '../lib/store';
import { ItemGlyph } from './ItemGlyph';
import styles from './CraftingPanel.module.css';

const STATION_LABEL: Record<RecipeDefinition['station'], string> = { hand: 'Hand', campfire: 'Campfire', workbench: 'Workbench' };
const STATION_ORDER: RecipeDefinition['station'][] = ['hand', 'campfire', 'workbench'];

function unlockHint(recipe: RecipeDefinition): string {
  const u = recipe.unlock;
  switch (u.kind) {
    case 'milestone':
      return MILESTONE_BY_ID[u.milestoneId].name;
    case 'poi_discovered':
      return `Discover ${POI_BY_ID[u.poiId].name}`;
    case 'item_discovered':
      return `Find ${ITEM_BY_ID[u.itemId].name}`;
    default:
      return '';
  }
}

function blockedReason(view: RecipeView, recipe: RecipeDefinition): string | null {
  if (view.craftable) return null;
  if (!view.unlocked) {
    const hint = unlockHint(recipe);
    return hint ? `Locked · ${hint}` : 'Locked';
  }
  if (!view.stationAvailable) return `Needs ${STATION_LABEL[recipe.station]}`;
  if (view.missing.length > 0) return 'Missing ingredients';
  return 'Inventory full';
}

function RecipeRow({ runtime, view, held }: { runtime: GameRuntime; view: RecipeView; held: (itemId: string) => number }) {
  const recipe = RECIPE_BY_ID[view.recipeId];
  const output = ITEM_BY_ID[recipe.output.itemId];
  const reason = blockedReason(view, recipe);
  const kitHeld = output.placesStructure !== undefined && held(output.id) > 0;
  const muted = !view.unlocked;
  return (
    <li className={`${styles.row} ${muted ? styles.muted : ''}`} aria-label={`${output.name}${reason ? `, ${reason}` : ', craftable'}`}>
      <div className={styles.output}>
        <ItemGlyph slot={{ itemId: output.id, quantity: recipe.output.quantity }} size={44} />
        <div className={styles.outputText}>
          <span className={styles.name}>
            {output.name}
            {recipe.output.quantity > 1 ? ` ×${recipe.output.quantity}` : ''}
          </span>
          <span className={styles.station}>{STATION_LABEL[recipe.station]}</span>
        </div>
      </div>
      <ul className={styles.ingredients} aria-label="Ingredients">
        {recipe.ingredients.map((ing) => {
          const have = held(ing.itemId);
          const short = have < ing.quantity;
          return (
            <li key={ing.itemId} className={`${styles.chip} ${short ? styles.short : ''}`}>
              {short ? '! ' : ''}
              {ing.quantity}× {ITEM_BY_ID[ing.itemId].name}
              <span className={styles.have}>
                {' '}
                {have}/{ing.quantity}
              </span>
            </li>
          );
        })}
      </ul>
      <div className={styles.actions}>
        {reason && <span className={styles.reason}>{reason}</span>}
        <button type="button" className={styles.craft} disabled={!view.craftable} onClick={() => runtime.submit({ type: 'craft', recipeId: recipe.id })}>
          Craft
        </button>
        {output.placesStructure !== undefined && kitHeld && (
          <button
            type="button"
            className={styles.place}
            onClick={() => {
              if (output.placesStructure === undefined) return;
              runtime.submit({ type: 'place:start', structureId: output.placesStructure });
              runtime.toggleCrafting();
            }}
          >
            Place {STRUCTURE_BY_ID[output.placesStructure].name}
          </button>
        )}
      </div>
    </li>
  );
}

/** Data-driven crafting list (02 §9). Crafting is a request; the simulation validates and consumes atomically. */
export function CraftingPanel({ runtime }: { runtime: GameRuntime }) {
  const hud = useStore(runtime.hud);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') runtime.toggleCrafting();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runtime]);

  const held = (itemId: string): number => countItem(hud.inventory, itemId);
  const rank = (v: RecipeView): number => (v.craftable ? 0 : v.unlocked ? 1 : 2);
  const groups = STATION_ORDER.map((station) => ({
    station,
    rows: hud.recipes.filter((v) => RECIPE_BY_ID[v.recipeId].station === station).sort((a, b) => rank(a) - rank(b)),
  })).filter((g) => g.rows.length > 0);
  const stationsText = hud.stations.map((s) => (s in STATION_LABEL ? STATION_LABEL[s as RecipeDefinition['station']] : s)).join(', ');

  return (
    <div className={styles.backdrop}>
      <div className={styles.panel} role="dialog" aria-modal="true" aria-label="Crafting">
        <div className={styles.header}>
          <h2 className={styles.title}>Crafting</h2>
          <span className={styles.stations}>Stations in reach: {stationsText || 'Hand'}</span>
          <button type="button" className={styles.close} onClick={runtime.toggleCrafting}>
            Close
          </button>
        </div>
        {hud.recipes.length === 0 && <p className={styles.empty}>No recipes known.</p>}
        {groups.map((g) => (
          <section key={g.station} className={styles.group} aria-label={`${STATION_LABEL[g.station]} recipes`}>
            <h3 className={styles.groupTitle}>{STATION_LABEL[g.station]}</h3>
            <ul className={styles.list}>
              {g.rows.map((v) => (
                <RecipeRow key={v.recipeId} runtime={runtime} view={v} held={held} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

export type { ItemId as CraftingItemId };
