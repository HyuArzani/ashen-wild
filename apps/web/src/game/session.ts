import type { BossView, BossWorldView, BossZoneView, GateCommand, IslandSim, MapDiscovery, SimEvent, SimPlayer, WorldCommand } from '@ashen/game-core';
import type { RecipeAvailability } from '@ashen/game-core';
import type { GeneratedIsland, IslandPlan } from '@ashen/worldgen';

/**
 * What the scene needs from a game session, whether the simulation runs in
 * this tab (LocalSession) or on the authoritative server (NetSession).
 * The scene never decides outcomes; it renders `island`, forwards intents
 * through `apply`, and reacts to the events `step` returns.
 */
export interface GameSession {
  readonly kind: 'local' | 'online';
  readonly playerId: string;
  readonly seed: number;
  /** Island the local player is on; the scene re-creates itself when `islandId` changes. */
  readonly islandId: string;
  readonly island: IslandSim;
  readonly player: SimPlayer;
  readonly generated: GeneratedIsland;
  readonly env: { isBlocked: (tx: number, ty: number) => boolean; isBuildable: (tx: number, ty: number) => boolean; isDock: (tx: number, ty: number) => boolean };
  /** Islands the party may sail to now; the locked final island is absent until it unlocks. Updated live (`world:known_islands`). */
  readonly knownIslandIds: readonly string[];
  /** The world's archipelago plan in order (M13): every island with its template. */
  readonly islandPlan: IslandPlan;
  /** The final island's id, or null for a legacy two-island world. */
  readonly finalIslandId: string | null;
  /** M14: bosses on this island (positions interpolated online), their lingering zones, and the world-wide boss state (null before the server sends it). */
  readonly bosses: readonly BossView[];
  readonly bossZones: readonly BossZoneView[];
  readonly bossWorld: BossWorldView | null;
  /** Movement input for this frame (predicted locally; authoritative online). */
  move(move: { x: number; y: number }, dt: number): void;
  /** Advances local time / applies network updates and returns events to render. */
  step(dt: number): SimEvent[];
  /** Submits an intent. Online, `accepted` is optimistic and rejections arrive as `command:rejected` events. */
  apply(command: WorldCommand | GateCommand): { accepted: boolean; reason: string | null; events: SimEvent[] };
  stations(): Set<string>;
  recipes(): RecipeAvailability[];
  /** Fog-of-war discovery per island, persisted with the world when the session supports it. */
  getDiscovery?(islandId: string): MapDiscovery | undefined;
  setDiscovery?(islandId: string, discovery: MapDiscovery): void;
  /** Persist now (local) or no-op (server autosaves). */
  save(): Promise<void>;
  /** Online only: leave the world on purpose and resolve once the server has let go of the seat (or a short wait passed). */
  leave?(): Promise<void>;
  /** Called when the scene is torn down. */
  dispose(): void;
}
