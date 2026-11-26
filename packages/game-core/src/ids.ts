import { z } from 'zod';

/**
 * Stable identifier contracts. Content IDs (items, recipes, enemies...) are
 * snake_case keys owned by @ashen/game-data. Runtime IDs are opaque strings
 * minted by the authoritative server and stable for the life of a world.
 */

/** snake_case key for authored content: `wood_log`, `bramble_boar`. */
export const ContentIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/, 'content id must be snake_case');
export type ContentId = z.infer<typeof ContentIdSchema>;

const opaqueId = (label: string) => z.string().min(1, `${label} must not be empty`).max(64);

export const WorldIdSchema = opaqueId('worldId');
export const IslandIdSchema = opaqueId('islandId');
export const EntityIdSchema = opaqueId('entityId');
export const PlayerIdSchema = opaqueId('playerId');
export const UserIdSchema = opaqueId('userId');
export const CommandIdSchema = opaqueId('commandId');

export type WorldId = z.infer<typeof WorldIdSchema>;
export type IslandId = z.infer<typeof IslandIdSchema>;
export type EntityId = z.infer<typeof EntityIdSchema>;
export type PlayerId = z.infer<typeof PlayerIdSchema>;
export type UserId = z.infer<typeof UserIdSchema>;
export type CommandId = z.infer<typeof CommandIdSchema>;

/** Island-local tile coordinate, non-negative integers. */
export const TileCoordSchema = z.object({
  tx: z.number().int().min(0),
  ty: z.number().int().min(0),
});
export type TileCoord = z.infer<typeof TileCoordSchema>;

/** Chunk coordinate within an island. */
export const ChunkCoordSchema = z.object({
  cx: z.number().int().min(0),
  cy: z.number().int().min(0),
});
export type ChunkCoord = z.infer<typeof ChunkCoordSchema>;

/** Continuous world-space position in pixels/units within an island. */
export const Vec2Schema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});
export type Vec2 = z.infer<typeof Vec2Schema>;
