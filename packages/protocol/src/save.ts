import { z } from 'zod';
import {
  DeathCacheStateSchema,
  IslandIdSchema,
  MapDiscoverySchema,
  PlayerStateSchema,
  ResourceNodeStateSchema,
  StructureStateSchema,
  TileOverrideSchema,
  UserIdSchema,
  WeatherSchema,
  WorldClockSchema,
  WorldIdSchema,
  EntityIdSchema,
  FINAL_DOCK_GATE_ENABLED,
  initialLockedIslandIds,
} from '@ashen/game-core';
import { BossIdSchema, CATALOGUE_VERSION, ItemIdSchema, MilestoneIdSchema } from '@ashen/game-data';
import { GENERATOR_VERSION, IslandMetadataSchema, IslandPlanSchema, LEGACY_ISLAND_PLAN, WorldSeedSchema, type IslandPlan } from '@ashen/worldgen';

/**
 * Persisted world format (04_TECHNICAL_DESIGN §6). Stored as versioned JSONB.
 * Bump SAVE_SCHEMA_VERSION on any change that an old save cannot satisfy,
 * and add a migration step in `MIGRATIONS` for the previous version.
 */
export const SAVE_SCHEMA_VERSION = 5;
// 2 (M11): every player's `state.checkpoint` is required. Migration 1 -> 2 sets it to the
//   island spawn. `activeCamp` stays in the document for now but is no longer the respawn
//   rule; the checkpoint is.
// 3 (M12): every player gains `transferKeys` (satchel idempotency keys the room applied to that
//   player, newest last, at most TRANSFER_KEYS_KEPT). Migration 2 -> 3 is additive: absent means [].
//   The key list is how crash recovery decides whether a prepared transfer reached the world save
//   (accounts/satchel-store.ts).
// 4 (M13): the document stores `islandPlan` (island id + template for every island of the world, rolled from the seed at creation;
//   02 §19) and `finalDockUnlocked`. Migration 3 -> 4 gives older worlds the legacy plan [hearth_isle, greenveil_isle] (taking each
//   template from the saved island metadata when present) and finalDockUnlocked true, so they keep loading and regenerating as before:
//   island metadata keeps its own generatorVersion, and templateForVersion regenerates v1/v2 islands without any M13 content.
// 5 (M14): the document stores `bosses` (BossWorldSaveSchema: guardian defeatedAt and relicClaimed per island, roaming boss and
//   nextDueAt per island, delivered relic ids, gate open, warden defeated, the rolled Warden weapon), or null until the host rolls it.
//   Migration 4 -> 5 sets null; the host rolls it from the seed on load.

const timestamp = z.number().int().min(0);

/** Per player, the newest satchel keys kept in the save; only the one pending transfer must survive until it commits, the rest are replay history. */
export const TRANSFER_KEYS_KEPT = 16;

export const IslandSaveSchema = z.object({
  metadata: IslandMetadataSchema,
  /** Modified chunk state: tiles that differ from generation (04 §6). Refined in M2. */
  tileOverrides: z.array(TileOverrideSchema),
  /** Only nodes that differ from freshly generated state (harvested or regrowing). */
  resourceNodes: z.array(ResourceNodeStateSchema),
  structures: z.array(StructureStateSchema),
  deathCaches: z.array(DeathCacheStateSchema),
  /** POI container entity ids whose loot has been claimed (prevents double grants). */
  claimedPoiIds: z.array(EntityIdSchema),
});
export type IslandSave = z.infer<typeof IslandSaveSchema>;

export const PlayerSaveSchema = z.object({
  userId: UserIdSchema,
  /** Includes `checkpoint` (migration 1 -> 2 fills it in). */
  state: PlayerStateSchema,
  milestoneIds: z.array(MilestoneIdSchema),
  discoveredItemIds: z.array(z.string()).default([]),
  discoveredPoiIds: z.array(z.string()).default([]),
  /** M12: written by the room in the same save as the sim mutation it records. */
  transferKeys: z.array(z.string().min(1).max(64)).max(TRANSFER_KEYS_KEPT).default([]),
  lastSeenAt: timestamp,
});
export type PlayerSave = z.infer<typeof PlayerSaveSchema>;

export const WorldSaveV4Schema = z.object({
  schemaVersion: z.literal(4),
  catalogueVersion: z.number().int().positive(),
  generatorVersion: z.number().int().positive(),
  world: z.object({
    id: WorldIdSchema,
    name: z.string().trim().min(1).max(40),
    seed: WorldSeedSchema,
    hostUserId: UserIdSchema,
    createdAt: timestamp,
    updatedAt: timestamp,
  }),
  clock: WorldClockSchema,
  weather: WeatherSchema,
  /** M13: every island of the archipelago in order; the last is the final island when there are 3 or more. Fixed at world creation. */
  islandPlan: IslandPlanSchema,
  /** M13: the final dock is sailable. True for legacy worlds and while the final-dock gate is off; M14 sets it when the second guardian falls. */
  finalDockUnlocked: z.boolean().default(true),
  /** Island the party is currently on; travel is party-wide in MVP. */
  activeIslandId: IslandIdSchema,
  islands: z.array(IslandSaveSchema).min(1),
  discovery: z.array(MapDiscoverySchema),
  players: z.array(PlayerSaveSchema),
  /** Legacy 1.0 party respawn camp; superseded by per-player `state.checkpoint` (M11). Kept so old saves still parse; null = none. */
  activeCamp: z.object({ islandId: IslandIdSchema, structureEntityId: EntityIdSchema }).nullable(),
  /** Monotonic counter for minting entity ids; never reused within a world. */
  nextEntitySerial: z.number().int().min(0),
});

/**
 * M14 world-level boss state (game-core `BossWorldState` minus live fields). Times are CLOCK seconds (`clockSeconds(clock)`:
 * day * cycle + secondsIntoCycle), which survive a reload. Live fight state is never saved: on load every living boss is at full
 * health, an active roaming boss is gone and its `nextDueAt` stands.
 */
export const BossWorldSaveSchema = z.object({
  /** One per island of the plan: its lair guardian. */
  guardians: z.array(z.object({ islandId: IslandIdSchema, bossId: BossIdSchema, defeatedAt: z.number().min(0).nullable(), relicClaimed: z.boolean() })),
  /** One per island of the plan: the roaming boss rolled for it and when it is next due. */
  roaming: z.array(z.object({ islandId: IslandIdSchema, bossId: BossIdSchema, nextDueAt: z.number().min(0) })),
  deliveredRelicIds: z.array(ItemIdSchema),
  gateOpen: z.boolean(),
  wardenDefeated: z.boolean(),
  wardenWeaponId: ItemIdSchema,
});
export type BossWorldSave = z.infer<typeof BossWorldSaveSchema>;

export const WorldSaveV5Schema = WorldSaveV4Schema.extend({
  schemaVersion: z.literal(5),
  /** M14: null until the host rolls it (a new world before its first save, or a world migrated from v4); the host fills it on load. */
  bosses: BossWorldSaveSchema.nullable().default(null),
});

/** Current save schema. Alias updated when a new version is introduced. */
export const WorldSaveSchema = WorldSaveV5Schema;
export type WorldSave = z.infer<typeof WorldSaveSchema>;

export type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/** Loss-free no-op step for versions whose only change is additive (zod defaults fill the new fields). */
export const identityMigration: Migration = (raw) => raw;

/** 1 -> 2: players predate checkpoints, so each starts at the spawn of the island their respawn point named. */
export const migrateV1ToV2: Migration = (raw) => {
  const players = Array.isArray(raw.players) ? raw.players : [];
  return {
    ...raw,
    players: players.map((p: unknown) => {
      if (typeof p !== 'object' || p === null) return p;
      const player = p as { state?: Record<string, unknown> };
      const state = player.state;
      if (!state || typeof state !== 'object' || state.checkpoint !== undefined) return p;
      const respawn = state.respawnPoint as { islandId?: unknown } | undefined;
      const islandId = typeof respawn?.islandId === 'string' ? respawn.islandId : state.islandId;
      return { ...player, state: { ...state, checkpoint: { islandId, kind: 'spawn', entityId: null } } };
    }),
  };
};

/**
 * Keyed by the version a migration upgrades FROM. Each step bumps
 * `schemaVersion` by one. Keep steps pure and loss-free. The one additive
 * change before v2 (player `discoveredItemIds` / `discoveredPoiIds`) is
 * covered by schema defaults, not a version bump.
 */
/**
 * 3 -> 4: adds the archipelago plan. A pre-M13 world is the 2-island legacy plan; each template is read from the saved island
 * metadata when that island exists (a solo world may have been forced onto another start template).
 */
export const migrateV3ToV4: Migration = (raw) => {
  const saved = Array.isArray(raw.islands) ? raw.islands : [];
  const templateOf = (islandId: string): unknown => {
    for (const i of saved) {
      const m = (i as { metadata?: { islandId?: unknown; templateId?: unknown } } | null)?.metadata;
      if (m && m.islandId === islandId) return m.templateId;
    }
    return undefined;
  };
  const islandPlan = LEGACY_ISLAND_PLAN.map((p) => ({ islandId: p.islandId, templateId: templateOf(p.islandId) ?? p.templateId }));
  return { ...raw, islandPlan, finalDockUnlocked: true };
};

/**
 * 4 -> 5 (M14): adds `bosses: null`. The host rolls the boss state from the seed on load: every guardian alive, no relic claimed,
 * the roaming schedule rolled fresh (first due 2-3 days after the CURRENT clock), gate closed, Warden alive. finalDockUnlocked is
 * untouched, so worlds saved while the M13 gate was off stay unlocked.
 */
export const migrateV4ToV5: Migration = (raw) => ({ ...raw, bosses: null });

export const MIGRATIONS: Readonly<Record<number, Migration>> = { 1: migrateV1ToV2, 2: identityMigration, 3: migrateV3ToV4, 4: migrateV4ToV5 };

export type MigrateResult =
  | { ok: true; save: WorldSave; migratedFrom: number }
  | { ok: false; error: string };

const VersionProbeSchema = z.object({ schemaVersion: z.number().int().positive() });

export interface MigrateOptions {
  /** Migration table to walk; defaults to MIGRATIONS. Tests inject chains. */
  migrations?: Readonly<Record<number, Migration>>;
  /** Version to upgrade to; defaults to SAVE_SCHEMA_VERSION. */
  targetVersion?: number;
}

export type ChainResult = { ok: true; doc: Record<string, unknown>; from: number } | { ok: false; error: string };

/** Walks the migration chain from the document's version to `target` without validating the result. Never throws. */
export function runMigrationChain(raw: unknown, migrations: Readonly<Record<number, Migration>>, target: number): ChainResult {
  const probe = VersionProbeSchema.safeParse(raw);
  if (!probe.success || typeof raw !== 'object' || raw === null) {
    return { ok: false, error: 'save has no valid schemaVersion' };
  }
  const from = probe.data.schemaVersion;
  if (from > target) {
    return { ok: false, error: `save schemaVersion ${from} is newer than supported ${target}` };
  }
  let doc: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  for (let v = from; v < target; v += 1) {
    const step = migrations[v];
    if (!step) return { ok: false, error: `no migration from schemaVersion ${v}` };
    doc = { ...step(doc), schemaVersion: v + 1 };
  }
  return { ok: true, doc, from };
}

/** Parses and upgrades a raw persisted document to the current schema. Never throws. */
export function migrateWorldSave(raw: unknown, options: MigrateOptions = {}): MigrateResult {
  const chain = runMigrationChain(raw, options.migrations ?? MIGRATIONS, options.targetVersion ?? SAVE_SCHEMA_VERSION);
  if (!chain.ok) return chain;
  const { doc, from } = chain;
  const parsed = WorldSaveSchema.safeParse(doc);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { ok: false, error: `save invalid at ${first?.path.join('.') ?? '<root>'}: ${first?.message ?? 'unknown'}` };
  }
  return { ok: true, save: parsed.data, migratedFrom: from };
}

export interface NewWorldInput {
  id: string;
  name: string;
  seed: number;
  hostUserId: string;
  now: number;
  starterIsland: IslandSave['metadata'];
  /** M13: the rolled plan (`rollIslandPlan(seed)`); defaults to the legacy 2-island plan so older callers keep working. */
  islandPlan?: IslandPlan;
  /** M14 (D7): whether the final dock starts hidden; defaults to game-core FINAL_DOCK_GATE_ENABLED (on). */
  finalDockGate?: boolean;
}

/** Builds an empty, valid save for a freshly created world. */
export function createNewWorldSave(input: NewWorldInput): WorldSave {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    catalogueVersion: CATALOGUE_VERSION,
    generatorVersion: GENERATOR_VERSION,
    world: {
      id: input.id,
      name: input.name,
      seed: input.seed,
      hostUserId: input.hostUserId,
      createdAt: input.now,
      updatedAt: input.now,
    },
    clock: { day: 0, secondsIntoCycle: 0 },
    weather: 'clear',
    islandPlan: input.islandPlan ?? LEGACY_ISLAND_PLAN,
    // M14 (D7): a new world with 3+ islands starts with its final dock hidden while the gate is on; a legacy 2-island plan has no final island
    finalDockUnlocked: initialLockedIslandIds(input.islandPlan ?? LEGACY_ISLAND_PLAN, { gateEnabled: input.finalDockGate ?? FINAL_DOCK_GATE_ENABLED }).length === 0,
    bosses: null,
    activeIslandId: input.starterIsland.islandId,
    islands: [{ metadata: input.starterIsland, tileOverrides: [], resourceNodes: [], structures: [], deathCaches: [], claimedPoiIds: [] }],
    discovery: [],
    players: [],
    activeCamp: null,
    nextEntitySerial: 0,
  };
}
