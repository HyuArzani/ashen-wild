'use client';

import { useEffect, useState } from 'react';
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

type StationFilter = 'all' | RecipeDefinition['station'];

/** Data-driven crafting list (02 §9). Crafting is a request; the simulation validates and consumes atomically. */
export function CraftingPanel({ runtime }: { runtime: GameRuntime }) {
  const hud = useStore(runtime.hud);
  const [filter, setFilter] = useState<StationFilter>('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') runtime.toggleCrafting();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runtime]);

  const held = (itemId: string): number => countItem(hud.inventory, itemId);
  const rank = (v: RecipeView): number => (v.craftable ? 0 : v.unlocked ? 1 : 2);
  const needle = query.trim().toLowerCase();
  const matches = (v: RecipeView): boolean => {
    const recipe = RECIPE_BY_ID[v.recipeId];
    if (filter !== 'all' && recipe.station !== filter) return false;
    if (!needle) return true;
    const output = ITEM_BY_ID[recipe.output.itemId];
    return output.name.toLowerCase().includes(needle) || recipe.ingredients.some((i) => ITEM_BY_ID[i.itemId].name.toLowerCase().includes(needle));
  };
  const groups = STATION_ORDER.map((station) => ({
    station,
    rows: hud.recipes.filter((v) => RECIPE_BY_ID[v.recipeId].station === station && matches(v)).sort((a, b) => rank(a) - rank(b)),
  })).filter((g) => g.rows.length > 0);
  const stationsText = hud.stations.map((s) => (s in STATION_LABEL ? STATION_LABEL[s as RecipeDefinition['station']] : s)).join(', ');
  const noStation = hud.stations.every((s) => s === 'hand');
  const filtered = groups.reduce((n, g) => n + g.rows.length, 0);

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
        <div className={styles.filters}>
          <div className={styles.chips} role="group" aria-label="Filter by station">
            {(['all', ...STATION_ORDER] as const).map((f) => (
              <button key={f} type="button" className={`${styles.filterChip} ${filter === f ? styles.filterOn : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {f === 'all' ? 'All' : STATION_LABEL[f]}
              </button>
            ))}
          </div>
          <input type="search" className={styles.search} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a recipe or ingredient" aria-label="Find a recipe or ingredient" />
        </div>
        {noStation && hud.ready && (
          <p className={styles.note} role="note">
            No station in reach. Campfire and workbench recipes need you to stand beside one; hand recipes work anywhere.
          </p>
        )}
        {!hud.ready && (
          <p className={styles.empty} role="status" aria-busy="true">
            Loading recipes…
          </p>
        )}
        {hud.campfireOffer && (
          <section className={styles.checkpointBox} aria-label="Checkpoint" data-testid="campfire-checkpoint">
            {hud.campfireOffer.state === 'active' ? (
              <p className={styles.checkpointText}>This is your checkpoint. You return here after a fall.</p>
            ) : (
              <>
                <p className={styles.checkpointText}>
                  {hud.campfireOffer.state === 'far' ? 'Stand closer to your campfire to make it your checkpoint.' : 'Make this campfire the place you return to after a fall.'}
                </p>
                <button
                  type="button"
                  className={styles.place}
                  disabled={hud.campfireOffer.state !== 'set'}
                  onClick={() => hud.campfireOffer && runtime.submit({ type: 'checkpoint:activate', entityId: hud.campfireOffer.entityId })}
                  data-testid="campfire-checkpoint-button"
                >
                  Set as checkpoint
                </button>
              </>
            )}
          </section>
        )}
        {hud.ready && hud.recipes.length === 0 && <p className={styles.empty}>No recipes known.</p>}
        {hud.ready && hud.recipes.length > 0 && filtered === 0 && (
          <p className={styles.empty} role="status">
            {needle ? `No recipes match "${query.trim()}".` : `No ${filter === 'all' ? '' : `${STATION_LABEL[filter as RecipeDefinition['station']]} `}recipes to show.`}{' '}
            <button type="button" className={styles.clear} onClick={() => { setQuery(''); setFilter('all'); }}>
              Clear filters
            </button>
          </p>
        )}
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
