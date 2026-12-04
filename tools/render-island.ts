import { generateIsland, TERRAIN_TILES, type GeneratedIsland } from '@ashen/worldgen';
import { ISLAND_TEMPLATE_IDS, type IslandTemplateId } from '@ashen/game-data';

/**
 * Dev tool: prints an island as ASCII for eyeballing generation.
 * usage: npx tsx tools/render-island.ts <seed> [templateId]
 */
const GLYPH: Record<(typeof TERRAIN_TILES)[number], string> = {
  deep_water: ' ',
  shallow_water: '~',
  sand: '.',
  grass: ',',
  forest_floor: '"',
  rock: '^',
};

export function renderAscii(island: GeneratedIsland): string {
  const { terrain: g, metadata, resources } = island;
  const rows: string[][] = [];
  for (let y = 0; y < g.heightTiles; y += 1) {
    const row: string[] = [];
    for (let x = 0; x < g.widthTiles; x += 1) row.push(GLYPH[TERRAIN_TILES[g.tiles[y * g.widthTiles + x] ?? 0] ?? 'deep_water']);
    rows.push(row);
  }
  const put = (tx: number, ty: number, ch: string): void => {
    const row = rows[ty];
    if (row && tx >= 0 && tx < row.length) row[tx] = ch;
  };
  for (const r of resources) put(r.tile.tx, r.tile.ty, r.nodeId === 'young_tree' ? 'T' : r.nodeId === 'iron_vein' ? 'I' : r.nodeId.endsWith('rock') ? 'o' : r.nodeId === 'berry_bush' ? 'b' : r.nodeId === 'herb_patch' ? 'h' : r.nodeId === 'fiber_patch' ? 'f' : r.nodeId === 'mushroom_cluster' ? 'm' : r.nodeId === 'reed_bed' ? 'r' : r.nodeId === 'bog_iron_deposit' ? 'B' : r.nodeId === 'frost_lichen_patch' ? 'l' : r.nodeId === 'ice_crystal_node' ? 'c' : r.nodeId === 'ember_ore_vein' ? 'e' : r.nodeId === 'obsidian_outcrop' ? 'O' : 't');
  for (const h of metadata.hazards ?? []) put(h.tile.tx, h.tile.ty, h.hazardId === 'heat_vent' ? 'v' : 'x');
  for (const z of metadata.enemyZones) put(z.center.tx, z.center.ty, 'E');
  for (const p of metadata.pois) put(p.interactTile.tx, p.interactTile.ty, 'P');
  for (const d of metadata.dockTiles) put(d.tx, d.ty, 'D');
  put(metadata.spawnTile.tx, metadata.spawnTile.ty, '@');
  return rows.map((r) => r.join('')).join('\n');
}

/**
 * usage: npm run island -- <seed> [templateId]
 * M13: without a templateId every template is rendered (the final candidates also as the final island, with their gate).
 * Poison pools and heat vents are drawn as 'x' and 'v' once the generator places them.
 */
const USAGE = `usage: npm run island -- <seed> [templateId]   (templateId: ${ISLAND_TEMPLATE_IDS.join(' | ')}; omit it to render all five)`;
const seedArg = process.argv[2];
if (seedArg === undefined) {
  console.error(USAGE);
  process.exit(1);
}
if (seedArg !== undefined) {
  if (!Number.isFinite(Number(seedArg))) {
    console.error(`bad seed "${seedArg}". ${USAGE}`);
    process.exit(1);
  }
  const seed = Number(seedArg) >>> 0;
  const only = process.argv[3] as IslandTemplateId | undefined;
  if (only !== undefined && !(ISLAND_TEMPLATE_IDS as readonly string[]).includes(only)) {
    console.error(`unknown template "${only}". ${USAGE}`);
    process.exit(1);
  }
  const jobs: { templateId: IslandTemplateId; isFinal: boolean }[] = only
    ? [{ templateId: only, isFinal: only === 'frostglass_isle' || only === 'cinder_isle' }]
    : ISLAND_TEMPLATE_IDS.map((templateId) => ({ templateId, isFinal: templateId === 'frostglass_isle' || templateId === 'cinder_isle' }));
  let failed = false;
  for (const { templateId, isFinal } of jobs) {
    const result = generateIsland({ worldSeed: seed, islandId: 'island_0', templateId, isFinal });
    if (!result.ok) {
      console.error(templateId, result.error, result.rejectedAttempts);
      failed = true;
      continue;
    }
    const { metadata, resources } = result.island;
    console.log(renderAscii(result.island));
    console.log(`seed=${seed} template=${templateId}${isFinal ? ' (final)' : ''} size=${metadata.widthTiles} attempt=${metadata.attempt} docks=${metadata.dockTiles.length} pois=${metadata.pois.map((p) => p.poiId).join(',')} zones=${metadata.enemyZones.length} hazards=${(metadata.hazards ?? []).length} cells=${metadata.discoverableCells ?? 0} nodes=${resources.length}`);
    const counts = new Map<string, number>();
    for (const r of resources) counts.set(r.nodeId, (counts.get(r.nodeId) ?? 0) + 1);
    console.log([...counts].map(([k, v]) => `${k}=${v}`).join(' '));
    if (result.rejectedAttempts.length) console.log('rejected attempts:', JSON.stringify(result.rejectedAttempts));
  }
  if (failed) process.exit(1);
}
