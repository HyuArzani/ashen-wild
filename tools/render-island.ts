import { generateIsland, TERRAIN_TILES, type GeneratedIsland } from '@ashen/worldgen';
import type { IslandTemplateId } from '@ashen/game-data';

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
  for (const r of resources) put(r.tile.tx, r.tile.ty, r.nodeId === 'young_tree' ? 'T' : r.nodeId === 'iron_vein' ? 'I' : r.nodeId.endsWith('rock') ? 'o' : r.nodeId === 'berry_bush' ? 'b' : r.nodeId === 'herb_patch' ? 'h' : r.nodeId === 'fiber_patch' ? 'f' : 't');
  for (const z of metadata.enemyZones) put(z.center.tx, z.center.ty, 'E');
  for (const p of metadata.pois) put(p.interactTile.tx, p.interactTile.ty, 'P');
  for (const d of metadata.dockTiles) put(d.tx, d.ty, 'D');
  put(metadata.spawnTile.tx, metadata.spawnTile.ty, '@');
  return rows.map((r) => r.join('')).join('\n');
}

const seedArg = process.argv[2];
if (seedArg !== undefined) {
  const seed = Number(seedArg) >>> 0;
  const templateId = (process.argv[3] ?? 'hearth_isle') as IslandTemplateId;
  const result = generateIsland({ worldSeed: seed, islandId: 'island_0', templateId });
  if (!result.ok) {
    console.error(result.error, result.rejectedAttempts);
    process.exit(1);
  }
  const { metadata, resources } = result.island;
  console.log(renderAscii(result.island));
  console.log(`seed=${seed} template=${templateId} size=${metadata.widthTiles} attempt=${metadata.attempt} docks=${metadata.dockTiles.length} pois=${metadata.pois.map((p) => p.poiId).join(',')} zones=${metadata.enemyZones.length} nodes=${resources.length}`);
  const counts = new Map<string, number>();
  for (const r of resources) counts.set(r.nodeId, (counts.get(r.nodeId) ?? 0) + 1);
  console.log([...counts].map(([k, v]) => `${k}=${v}`).join(' '));
  if (result.rejectedAttempts.length) console.log('rejected attempts:', JSON.stringify(result.rejectedAttempts));
}
