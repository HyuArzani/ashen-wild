/**
 * Page-side source of the smoke and perf boss fixture (see `fixture.ts`). Not imported by the app: `tools/browser-smoke.ts`
 * and `tools/perf-probe.ts` evaluate it in the page, then pick a case by setting `window.__bossCase`.
 *
 * Cases: line, cone, ring, chain, zone, safe, pull (one boss + one telegraph held half-filled), echo (a Warden with an echo),
 * zones (lingering zone of each kind plus a boss), costumes (an Ember Wyrm cycling nothing: set `window.__bossPhase`),
 * heavy (Ash Storm telegraph + every zone kind, the perf worst case), none.
 */
export const BOSS_FIXTURE_SOURCE = `
(() => {
  window.__bossCase = 'line';
  window.__bossPhase = 0;
  window.__bossId = 'thornback_matriarch';
  window.__ashenBossFixture = (now, p) => {
    const c = window.__bossCase;
    if (c === 'none') return { bosses: [], bossZones: [], bossWorld: null };
    const at = (dx, dy) => ({ x: p.x + dx, y: p.y + dy });
    const bossId = c === 'echo' ? 'ashen_warden' : window.__bossId;
    const phaseCount = { thornback_matriarch: 2, verdant_stalker: 2, mire_hulk: 2, rime_colossus: 3, ember_wyrm: 3, ashen_warden: 3 }[bossId] || 1;
    const boss = (over) => ({
      id: 'fx1', bossId, kind: c === 'echo' ? 'final' : 'guardian', position: at(150, 0), facing: 'w', health: 300, maxHealth: 520,
      phase: Math.min(phaseCount - 1, window.__bossPhase), phaseCount, ai: 'telegraph', stateUntil: 0, isEcho: false,
      arenaCenter: at(0, 0), arenaRadiusUnits: 448, attack: null, targetPlayerId: null, healthScaled: false, ...over,
    });
    const attack = (geometry, extra) => ({
      attackId: 'fx_attack', geometry, telegraphStartsAt: now - 0.5, activeStartsAt: now + 0.5, activeEndsAt: now + 1.1,
      recoveryEndsAt: now + 2.5, hitTimes: [now + 0.5], ...extra,
    });
    const dir = { x: -1, y: 0 };
    const geometries = {
      line: { shape: 'line', origin: at(150, 0), direction: dir, lengthUnits: 256, widthUnits: 48 },
      cone: { shape: 'cone', origin: at(150, 0), direction: dir, radiusUnits: 128, angleDegrees: 90 },
      ring: { shape: 'ring', centers: [at(150, 0)], radiusUnits: 96 },
      chain: { shape: 'ring', centers: [at(-60, -40), at(-60, 60), at(60, 0)], radiusUnits: 70 },
      zone: { shape: 'zone', centers: [at(-90, -80), at(-90, 90)], radiusUnits: 64, safe: false },
      safe: { shape: 'zone', centers: [at(-120, -90), at(40, 140), at(180, -60)], radiusUnits: 64, safe: true },
      pull: { shape: 'pull', origin: at(150, 0), direction: dir, lengthUnits: 192, widthUnits: 128, pullUnits: 96 },
    };
    const zones = [
      { id: 'z1', ownerBossEntityId: 'fx1', kind: 'thorn_row', geometry: { shape: 'line', origin: at(-200, 120), direction: { x: 1, y: 0 }, lengthUnits: 256, widthUnits: 32 }, createdAt: now - 1, until: now + 60, blocksMovement: false, pulse: null },
      { id: 'z2', ownerBossEntityId: 'fx1', kind: 'poison_pool', geometry: { shape: 'circle', center: at(-160, -140), radiusUnits: 64 }, createdAt: now - 1, until: now + 60, blocksMovement: false, pulse: null },
      { id: 'z3', ownerBossEntityId: 'fx1', kind: 'fire_trail', geometry: { shape: 'line', origin: at(-200, 190), direction: { x: 1, y: 0 }, lengthUnits: 256, widthUnits: 38 }, createdAt: now - 1, until: now + 60, blocksMovement: false, pulse: null },
      { id: 'z4', ownerBossEntityId: 'fx1', kind: 'shard_wall', geometry: { shape: 'line', origin: at(-60, -190), direction: { x: 1, y: 0 }, lengthUnits: 160, widthUnits: 32 }, createdAt: now - 1, until: now + 60, blocksMovement: true, pulse: null },
      { id: 'z5', ownerBossEntityId: 'fx1', kind: 'ember_vent', geometry: { shape: 'circle', center: at(160, 150), radiusUnits: 64 }, createdAt: now - 4.6, until: now + 1e6, blocksMovement: false, pulse: { cycleSeconds: 6, telegraphSeconds: 1.5, burstSeconds: 0.5 } },
    ];
    let bosses = [boss({})];
    if (c in geometries) bosses = [boss({ attack: attack(geometries[c], c === 'chain' ? { hitTimes: [now + 0.5, now + 0.8, now + 1.1], activeEndsAt: now + 1.4 } : {}) })];
    if (c === 'heavy') bosses = [boss({ attack: attack(geometries.safe, { activeStartsAt: now + 0.5 }) })];
    if (c === 'echo') bosses = [boss({ ai: 'engaged', phase: 2 }), boss({ id: 'fx2', bossId: 'thornback_matriarch', isEcho: true, phaseCount: 2, phase: 0, health: 150, maxHealth: 208, position: at(-140, 0), facing: 'e', ai: 'engaged' })];
    if (c === 'stagger') bosses = [boss({ ai: 'stagger' })];
    return { bosses, bossZones: c === 'zones' || c === 'heavy' ? zones : [], bossWorld: null };
  };
})();
`;
