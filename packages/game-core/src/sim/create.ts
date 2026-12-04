import { DAWN_SECONDS } from '../clock';
import { BALANCE } from '../constants';
import { addItems, createInventory } from '../inventory';
import { tileCenter } from '../movement';
import type { Vec2 } from '../ids';
import type { Facing, ResourceNodeState } from '../state';
import type { SimContent } from './content';
import type { EnemyZoneSim, IslandSim, SimPlayer } from './state';

/** Static island facts the sim needs; satisfied by @ashen/worldgen's GeneratedIsland pieces. */
export interface IslandSetup {
  islandId: string;
  widthTiles: number;
  heightTiles: number;
  spawnTile: { tx: number; ty: number };
  resources: readonly { id: string; nodeId: string; tile: { tx: number; ty: number } }[];
  enemyZones: readonly { id: string; enemyId: string; center: { tx: number; ty: number }; radiusTiles: number; count: number }[];
}

export function createIslandSim(setup: IslandSetup, content: SimContent): IslandSim {
  const nodes: Record<string, ResourceNodeState> = {};
  for (const r of setup.resources) {
    const def = content.node(r.nodeId);
    nodes[r.id] = { id: r.id, nodeId: r.nodeId, tile: r.tile, harvestsRemaining: def?.harvests ?? 1, regrowAtWorldSeconds: null };
  }
  const zones: EnemyZoneSim[] = setup.enemyZones.map((z) => ({
    id: z.id,
    enemyId: z.enemyId,
    center: tileCenter(z.center.tx, z.center.ty),
    radiusUnits: z.radiusTiles * 32,
    count: z.count,
  }));
  return {
    islandId: setup.islandId,
    worldSeconds: 0,
    // new worlds begin just after dawn so the first dusk warning lands ~10 min in (02 §2)
    clock: { day: 0, secondsIntoCycle: DAWN_SECONDS },
    weather: 'clear',
    bounds: { widthTiles: setup.widthTiles, heightTiles: setup.heightTiles },
    spawn: tileCenter(setup.spawnTile.tx, setup.spawnTile.ty),
    players: {},
    nodes,
    structures: {},
    enemies: {},
    zones,
    healingZones: [],
    deathCaches: {},
    nextSerial: 0,
  };
}

export interface NewPlayerInput {
  id: string;
  userId: string;
  characterId: string;
  displayName: string;
  position?: Vec2;
  facing?: Facing;
}

export function createPlayer(sim: IslandSim, input: NewPlayerInput, content: SimContent): SimPlayer {
  const kit = content.character(input.characterId)?.startingKit ?? [];
  const added = addItems(createInventory(), kit, (id) => content.item(id)).inventory;
  // starting kit goes straight onto the hotbar so it is usable without opening the bag
  const filled = added.slots.map((s, i) => (s ? i : null)).filter((i): i is number => i !== null);
  const inventory = { ...added, hotbar: added.hotbar.map((ref, i) => ref ?? filled[i] ?? null) };
  const position = input.position ?? { ...sim.spawn };
  return {
    id: input.id,
    userId: input.userId,
    characterId: input.characterId,
    displayName: input.displayName,
    islandId: sim.islandId,
    position,
    facing: input.facing ?? 's',
    vitals: { health: BALANCE.health.max, hunger: BALANCE.hunger.max, stamina: BALANCE.stamina.max },
    lifeState: 'alive',
    inventory,
    equipment: { main_hand: null, body: null },
    unlockedRecipeIds: [],
    unlockedSkillIds: [],
    skillPoints: 0,
    respawnPoint: { islandId: sim.islandId, position: { ...sim.spawn } },
    checkpoint: { islandId: sim.islandId, kind: 'spawn', entityId: null },
    deathCacheIds: [],
    milestoneIds: [],
    discoveredItemIds: kit.map((k) => k.itemId),
    discoveredPoiIds: [],
    attackReadyAt: 0,
    dodgeUntil: 0,
    invulnerableUntil: 0,
    abilityReadyAt: 0,
    quickHarvestUntil: 0,
    gather: null,
    respawnAt: null,
    starvingSeconds: 0,
    lastDamagedAt: -1e9,
    poisonWardUntil: 0,
    warmthUntil: 0,
    poisoned: false,
    chilled: false,
  };
}

export function addPlayer(sim: IslandSim, player: SimPlayer): IslandSim {
  return { ...sim, players: { ...sim.players, [player.id]: player } };
}
