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
} from '@ashen/game-core';
import { CATALOGUE_VERSION, MilestoneIdSchema } from '@ashen/game-data';
import { GENERATOR_VERSION, IslandMetadataSchema, WorldSeedSchema } from '@ashen/worldgen';

/**
 * Persisted world format (04_TECHNICAL_DESIGN §6). Stored as versioned JSONB.
 * Bump SAVE_SCHEMA_VERSION on any change that an old save cannot satisfy,
 * and add a migration step in `MIGRATIONS` for the previous version.
 */
export const SAVE_SCHEMA_VERSION = 1;

const timestamp = z.number().int().min(0);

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
  state: PlayerStateSchema,
  milestoneIds: z.array(MilestoneIdSchema),
  discoveredItemIds: z.array(z.string()).default([]),
  discoveredPoiIds: z.array(z.string()).default([]),
  lastSeenAt: timestamp,
});
export type PlayerSave = z.infer<typeof PlayerSaveSchema>;

export const WorldSaveV1Schema = z.object({
  schemaVersion: z.literal(1),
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
  /** Island the party is currently on; travel is party-wide in MVP. */
  activeIslandId: IslandIdSchema,
  islands: z.array(IslandSaveSchema).min(1),
  discovery: z.array(MapDiscoverySchema),
  players: z.array(PlayerSaveSchema),
  /** Active camp used as the party respawn point; null = world spawn. */
  activeCamp: z.object({ islandId: IslandIdSchema, structureEntityId: EntityIdSchema }).nullable(),
  /** Monotonic counter for minting entity ids; never reused within a world. */
  nextEntitySerial: z.number().int().min(0),
});

/** Current save schema. Alias updated when a new version is introduced. */
export const WorldSaveSchema = WorldSaveV1Schema;
export type WorldSave = z.infer<typeof WorldSaveSchema>;

export type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/** Loss-free no-op step for versions whose only change is additive (zod defaults fill the new fields). */
export const identityMigration: Migration = (raw) => raw;

/**
 * Keyed by the version a migration upgrades FROM. Each step bumps
 * `schemaVersion` by one. Keep steps pure and loss-free. Empty while v1 is
 * current: the one additive change so far (player `discoveredItemIds` /
 * `discoveredPoiIds`) is covered by schema defaults, not a version bump.
 */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {};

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
    activeIslandId: input.starterIsland.islandId,
    islands: [{ metadata: input.starterIsland, tileOverrides: [], resourceNodes: [], structures: [], deathCaches: [], claimedPoiIds: [] }],
    discovery: [],
    players: [],
    activeCamp: null,
    nextEntitySerial: 0,
  };
}
