import { describe, expect, it } from 'vitest';
import { generateIsland } from './island';
import { hashString } from './rng';

/**
 * Islands saved at generator v1 or v2 regenerate from the seed on load, so they must come out exactly as they did before M13
 * (no lair, no hazards, old template and POI order and ids). These fingerprints were captured from the pre-M13 commit 81285ed:
 * metadata (without the M13 fields), resource placements and terrain.
 */
const GOLDEN: Record<string, string> = {
 "1/hearth_isle/1": "3807097288.545975452.3243756682",
 "1/hearth_isle/2": "2571994410.545975452.3243756682",
 "1/greenveil_isle/1": "163293569.987706104.1428144984",
 "1/greenveil_isle/2": "1797792254.987706104.1428144984",
 "42/hearth_isle/1": "2293060785.865560336.2428968206",
 "42/hearth_isle/2": "155882498.865560336.2428968206",
 "42/greenveil_isle/1": "156546889.4028831858.1157407625",
 "42/greenveil_isle/2": "1070716574.4028831858.1157407625",
 "20240229/hearth_isle/1": "1905429891.2977576185.181644081",
 "20240229/hearth_isle/2": "2037507840.2977576185.181644081",
 "20240229/greenveil_isle/1": "4168303637.1859717949.1576015674",
 "20240229/greenveil_isle/2": "214888090.1859717949.1576015674",
 "987654321/hearth_isle/1": "2845101853.2631271662.925044361",
 "987654321/hearth_isle/2": "1806698434.2631271662.925044361",
 "987654321/greenveil_isle/1": "565811528.2386068065.1426841020",
 "987654321/greenveil_isle/2": "4042279393.2386068065.1426841020",
 "12345/hearth_isle/1": "705238897.3079856814.456848253",
 "12345/hearth_isle/2": "2752289403.3079856814.456848253",
 "12345/greenveil_isle/1": "1617265005.3882801584.981541753",
 "12345/greenveil_isle/2": "3664259706.3882801584.981541753"
};

describe('legacy generation (pre-M13 islands keep loading unchanged)', () => {
  it.each(Object.keys(GOLDEN))('%s matches the pre-M13 fingerprint', (key) => {
    const [seed, templateId, version] = key.split('/') as [string, 'hearth_isle' | 'greenveil_isle', string];
    const r = generateIsland({ worldSeed: Number(seed), islandId: templateId === 'hearth_isle' ? 'island_0' : 'island_1', templateId, generatorVersion: Number(version) });
    if (!r.ok) throw new Error(r.error);
    const x = r.island.metadata;
    const m = { islandId: x.islandId, templateId: x.templateId, generatorVersion: x.generatorVersion, attempt: x.attempt, widthTiles: x.widthTiles, heightTiles: x.heightTiles, spawnTile: x.spawnTile, dockTiles: x.dockTiles, pois: x.pois, enemyZones: x.enemyZones };
    const fp = [hashString(0, JSON.stringify(m)), hashString(1, JSON.stringify(r.island.resources)), hashString(2, Array.from(r.island.terrain.tiles).join(''))].join('.');
    expect(fp).toBe(GOLDEN[key]);
  });
});
