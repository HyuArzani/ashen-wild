import { describe, expect, it } from 'vitest';
import { BALANCE, SIMULATION } from './constants';
import { ContentIdSchema, Vec2Schema } from './ids';
import { InventorySchema, PlayerStateSchema, VitalsSchema } from './state';

describe('game-core contracts', () => {
  it('accepts snake_case content ids only', () => {
    expect(ContentIdSchema.safeParse('wood_log').success).toBe(true);
    expect(ContentIdSchema.safeParse('WoodLog').success).toBe(false);
    expect(ContentIdSchema.safeParse('wood-log').success).toBe(false);
  });

  it('bounds vitals by balance constants', () => {
    expect(VitalsSchema.safeParse({ health: 100, hunger: 0, stamina: 50 }).success).toBe(true);
    expect(VitalsSchema.safeParse({ health: BALANCE.health.max + 1, hunger: 0, stamina: 0 }).success).toBe(false);
  });

  it('rejects inventories larger than the slot budget', () => {
    const slots = Array.from({ length: BALANCE.inventory.slots + 1 }, () => null);
    expect(InventorySchema.safeParse({ slots, hotbar: [] }).success).toBe(false);
  });

  it('rejects non-finite positions', () => {
    expect(Vec2Schema.safeParse({ x: Number.NaN, y: 0 }).success).toBe(false);
  });

  it('parses a minimal player state', () => {
    const player = PlayerStateSchema.safeParse({
      id: 'p1',
      userId: 'u1',
      characterId: 'rowan',
      displayName: 'Tester',
      islandId: 'island_0',
      position: { x: 10, y: 20 },
      facing: 's',
      vitals: { health: 100, hunger: 100, stamina: 100 },
      lifeState: 'alive',
      inventory: { slots: [null, { itemId: 'berry', quantity: 4 }], hotbar: [1, null] },
      equipment: { main_hand: null, body: null },
      unlockedRecipeIds: ['rope_basic'],
      unlockedSkillIds: [],
      skillPoints: 0,
      respawnPoint: { islandId: 'island_0', position: { x: 0, y: 0 } },
      checkpoint: { islandId: 'island_0', kind: 'spawn', entityId: null },
      deathCacheIds: [],
    });
    expect(player.success).toBe(true);
  });

  it('keeps simulation rates within the documented range', () => {
    expect(SIMULATION.serverTickHz).toBe(20);
    expect(SIMULATION.snapshotHz).toBeGreaterThanOrEqual(10);
    expect(SIMULATION.snapshotHz).toBeLessThanOrEqual(SIMULATION.serverTickHz);
  });
});
