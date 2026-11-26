/**
 * Balance and simulation constants. Values come from 02_GDD and
 * 04_TECHNICAL_DESIGN; anything marked ASSUMPTION was not specified in the
 * documentation pack and should be confirmed during playtest.
 * Real-time values are in seconds; convert to ticks at the call site.
 */
export const BALANCE = {
  health: { max: 100 },
  hunger: {
    max: 100,
    /** 1 hunger point lost every 90 real seconds. */
    secondsPerPoint: 90,
    /** ASSUMPTION: grace period at zero hunger before health loss starts. */
    starvationGraceSeconds: 60,
    /** ASSUMPTION: health lost per second while starving after grace. */
    starvationHealthPerSecond: 0.5,
  },
  stamina: {
    max: 100,
    dodgeCost: 25,
    /** ASSUMPTION: stamina regenerated per second outside actions. */
    regenPerSecond: 20,
  },
  dayCycle: {
    daySeconds: 12 * 60,
    nightSeconds: 6 * 60,
    /** ASSUMPTION: dusk warning window before night begins. */
    duskWarningSeconds: 90,
  },
  death: {
    /** Fraction of each eligible stack dropped to the death cache, rounded down. */
    cacheDropFraction: 0.25,
    /** ASSUMPTION: respawn delay in seconds. */
    respawnDelaySeconds: 8,
    /** ASSUMPTION: death cache lifetime in seconds (one in-game day). */
    cacheLifetimeSeconds: 18 * 60,
  },
  inventory: {
    /** ASSUMPTION: main inventory slot count. */
    slots: 20,
    hotbarSlots: 5,
  },
  interaction: {
    /** ASSUMPTION: max distance (world units) for interact/harvest validation: two tiles. */
    rangeUnits: 64,
  },
  movement: {
    /** ASSUMPTION: base walk speed in world units per second. */
    speedUnitsPerSecond: 140,
  },
} as const;

export const SIMULATION = {
  serverTickHz: 20,
  snapshotHz: 10,
  maxPlayersPerWorld: 4,
  minPlayersPerWorld: 2,
  /** ASSUMPTION: seconds a disconnected player's slot is held for reconnect. */
  reconnectGraceSeconds: 90,
  /** ASSUMPTION: seconds an empty room stays loaded before save and unload. */
  emptyRoomUnloadSeconds: 120,
} as const;

export const WORLD_GRID = {
  chunkSizeTiles: 32,
  /** ASSUMPTION: tile size in world units at base render scale. */
  tileSizeUnits: 32,
  /** ASSUMPTION: chunks activated around each player (Chebyshev radius). */
  chunkActivationRadius: 2,
} as const;

export const TICK_SECONDS = 1 / SIMULATION.serverTickHz;
