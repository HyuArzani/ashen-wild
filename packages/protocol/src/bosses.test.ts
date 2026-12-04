import { describe, expect, it } from 'vitest';
import type { BossView, SimBoss } from '@ashen/game-core';
import { BossViewSchema, BossWorldViewSchema, BossZoneViewSchema, TelegraphGeometrySchema, toBossView } from './bosses';
import { CommandRejectReasonSchema, PlayerCommandSchema } from './commands';
import { DeltaSnapshotSchema, WorldEventSchema } from './events';
import { BossWorldSaveSchema, MIGRATIONS, SAVE_SCHEMA_VERSION, migrateV4ToV5, migrateWorldSave } from './save';
import { PROTOCOL_VERSION } from './version';

const view = (overrides: Partial<BossView> = {}): BossView => ({
  id: 'island_0:boss:0',
  bossId: 'thornback_matriarch',
  kind: 'guardian',
  position: { x: 400, y: 300 },
  facing: 's',
  health: 520,
  maxHealth: 520,
  phase: 0,
  phaseCount: 2,
  ai: 'telegraph',
  stateUntil: 101,
  isEcho: false,
  arenaCenter: { x: 400, y: 300 },
  arenaRadiusUnits: 448,
  attack: {
    attackId: 'matriarch_charge',
    geometry: { shape: 'line', origin: { x: 400, y: 300 }, direction: { x: 1, y: 0 }, lengthUnits: 256, widthUnits: 48 },
    telegraphStartsAt: 100,
    activeStartsAt: 101,
    activeEndsAt: 101.6,
    recoveryEndsAt: 103.4,
    hitTimes: [101],
  },
  targetPlayerId: 'p1',
  healthScaled: false,
  ...overrides,
});

describe('M14 boss wire contract', () => {
  it('is protocol 8 and save schema 5', () => {
    expect(PROTOCOL_VERSION).toBe(8);
    expect(SAVE_SCHEMA_VERSION).toBe(5);
  });

  it('parses every telegraph shape, boss views, zones and the world view', () => {
    const shapes = [
      { shape: 'line', origin: { x: 0, y: 0 }, direction: { x: 0, y: 1 }, lengthUnits: 100, widthUnits: 30 },
      { shape: 'cone', origin: { x: 0, y: 0 }, direction: { x: 1, y: 0 }, radiusUnits: 80, angleDegrees: 180 },
      { shape: 'ring', centers: [{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 160, y: 0 }], radiusUnits: 80 },
      { shape: 'zone', centers: [{ x: 10, y: 10 }, { x: 50, y: 50 }, { x: 90, y: 10 }], radiusUnits: 64, safe: true },
      { shape: 'pull', origin: { x: 0, y: 0 }, direction: { x: 1, y: 0 }, lengthUnits: 192, widthUnits: 128, pullUnits: 96 },
    ];
    for (const g of shapes) expect(TelegraphGeometrySchema.safeParse(g).success).toBe(true);
    expect(TelegraphGeometrySchema.safeParse({ shape: 'zone', centers: [], radiusUnits: 10, safe: false }).success).toBe(false);
    expect(BossViewSchema.safeParse(view()).success).toBe(true);
    expect(BossViewSchema.safeParse(view({ attack: null, ai: 'idle', isEcho: true, kind: 'guardian' })).success).toBe(true);
    const zone = { id: 'z1', ownerBossEntityId: 'island_0:boss:0', kind: 'ember_vent', geometry: { shape: 'circle', center: { x: 1, y: 2 }, radiusUnits: 48 }, createdAt: 5, until: 1e9, blocksMovement: false, pulse: { cycleSeconds: 6, telegraphSeconds: 1.2, burstSeconds: 0.5 } };
    expect(BossZoneViewSchema.safeParse(zone).success).toBe(true);
    const world = {
      guardians: [{ islandId: 'island_0', bossId: 'thornback_matriarch', alive: false, respawnsAt: 4000, relicClaimed: true }],
      roaming: [{ bossEntityId: 'island_1:boss:3', bossId: 'gloam_mother', islandId: 'island_1', center: { x: 100, y: 100 }, radiusUnits: 448 }],
      gate: { islandId: 'island_2', gateEntityId: 'island_2:poi:1', requiredRelicIds: ['relic_thorn', 'relic_verdant'], deliveredRelicIds: ['relic_thorn'], open: false },
      wardenDefeated: false,
    };
    expect(BossWorldViewSchema.safeParse(world).success).toBe(true);
    expect(WorldEventSchema.safeParse({ type: 'world:bosses', bosses: world }).success).toBe(true);
  });

  it('strips server bookkeeping from a SimBoss', () => {
    const sim: SimBoss = { ...view(), attackReadyAt: { matriarch_gore: 3 }, engagedAt: 90, emptySince: null, summonEntityIds: [], damageByPlayer: { p1: 40 }, ownerBossEntityId: null, sawNight: false, baseMaxHealth: 900, pendingAttackId: null, hitsDone: 0, relicGrant: null, extraDrops: [], echoPool: [], keepOut: [] };
    const out = toBossView(sim);
    expect(out).toEqual(view());
    expect(BossViewSchema.strict().safeParse(out).success).toBe(true);
  });

  it('carries bosses and zones in deltas, optional for older fixtures', () => {
    const shape = DeltaSnapshotSchema.shape;
    expect(shape.bosses.safeParse(undefined).success).toBe(true);
    expect(shape.bosses.safeParse([view()]).success).toBe(true);
    expect(shape.bossZones.safeParse(undefined).success).toBe(true);
    expect(shape.bossZones.safeParse([]).success).toBe(true);
  });

  it('parses the boss events, the affliction event and the relic delivery command', () => {
    const events = [
      { type: 'boss:spawned', boss: view(), reason: 'lair' },
      { type: 'boss:engaged', bossEntityId: 'b', bossId: 'mire_hulk', maxHealth: 1120, healthScaled: true, playerIds: ['p1', 'p2', 'p3', 'p4'] },
      { type: 'boss:telegraph', bossEntityId: 'b', attack: view().attack },
      { type: 'boss:damaged', bossEntityId: 'b', amount: 12, byPlayerId: 'p1', health: 508 },
      { type: 'boss:phase', bossEntityId: 'b', bossId: 'rime_colossus', phase: 1, phaseCount: 3, staggerUntil: 120 },
      { type: 'boss:reset', bossEntityId: 'b', bossId: 'rime_colossus' },
      { type: 'boss:defeated', bossEntityId: 'b', bossId: 'thornback_matriarch', kind: 'guardian', islandId: 'island_0', isEcho: false, relicItemId: 'relic_thorn', firstKill: true, byPlayerId: 'p1', position: { x: 1, y: 1 }, drops: [{ itemId: 'relic_thorn', quantity: 1 }] },
      { type: 'boss:announced', bossEntityId: 'b', bossId: 'gloam_mother', islandId: 'island_1', position: { x: 1, y: 1 }, radiusUnits: 448 },
      { type: 'boss:departed', bossEntityId: 'b', bossId: 'gloam_mother', islandId: 'island_1', reason: 'dawn' },
      { type: 'player:pulled', playerId: 'p1', bossEntityId: 'b', position: { x: 3, y: 4 } },
      { type: 'player:affliction', playerId: 'p1', status: 'slow', active: true, untilWorldSeconds: 30, magnitude: 0.4 },
      { type: 'relic:delivered', playerId: 'p1', itemId: 'relic_thorn', deliveredRelicIds: ['relic_thorn'], requiredRelicIds: ['relic_thorn', 'relic_verdant'] },
      { type: 'gate:opened', islandId: 'island_2', gateEntityId: 'island_2:poi:1' },
    ];
    for (const e of events) expect(WorldEventSchema.safeParse(e).success, e.type).toBe(true);
    // the M13 status event keeps its narrow enum (afflictions have their own event)
    expect(WorldEventSchema.safeParse({ type: 'player:status', playerId: 'p1', status: 'slow', active: true, untilWorldSeconds: 3 }).success).toBe(false);
    const cmd = { commandId: 'c1', sequence: 3, type: 'gate:deliver', payload: { gateEntityId: 'island_2:poi:1', hotbarSlot: 2 } };
    expect(PlayerCommandSchema.safeParse(cmd).success).toBe(true);
    expect(PlayerCommandSchema.safeParse({ ...cmd, payload: { gateEntityId: 'island_2:poi:1', hotbarSlot: -1 } }).success).toBe(false);
    for (const r of ['NOT_A_RELIC', 'RELIC_NOT_REQUIRED', 'RELIC_ALREADY_DELIVERED', 'GATE_ALREADY_OPEN']) expect(CommandRejectReasonSchema.safeParse(r).success).toBe(true);
  });

  it('migrates a v4 save to v5 with bosses null and the final dock flag untouched', () => {
    expect(MIGRATIONS[4]).toBe(migrateV4ToV5);
    expect(migrateV4ToV5({ schemaVersion: 4, finalDockUnlocked: true })).toEqual({ schemaVersion: 4, finalDockUnlocked: true, bosses: null });
    const saved = {
      guardians: [{ islandId: 'island_0', bossId: 'thornback_matriarch', defeatedAt: 2600, relicClaimed: true }],
      roaming: [{ islandId: 'island_0', bossId: 'gloam_mother', nextDueAt: 3000 }],
      deliveredRelicIds: ['relic_thorn'],
      gateOpen: false,
      wardenDefeated: false,
      wardenWeaponId: 'ash_brand',
    };
    expect(BossWorldSaveSchema.safeParse(saved).success).toBe(true);
    expect(BossWorldSaveSchema.safeParse({ ...saved, wardenWeaponId: 'not_an_item' }).success).toBe(false);
    expect(BossWorldSaveSchema.safeParse({ ...saved, guardians: [{ islandId: 'island_0', bossId: 'glass_sovereign', defeatedAt: null, relicClaimed: false }] }).success).toBe(false);
    expect(migrateWorldSave({ schemaVersion: 99 }).ok).toBe(false);
  });
});
