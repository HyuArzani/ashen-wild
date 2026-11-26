import { SIMULATION } from '@ashen/game-core';
import { CATALOGUE_VERSION, validateCatalogue } from '@ashen/game-data';
import { PROTOCOL_VERSION, SAVE_SCHEMA_VERSION } from '@ashen/protocol';
import { GENERATOR_VERSION } from '@ashen/worldgen';

/**
 * Authoritative game server entry point. M0 only proves the shared packages
 * load in Node and the content catalogue is consistent; the room manager
 * and simulation loop arrive in M6.
 */
export function bootReport(): { ok: boolean; lines: string[] } {
  const problems = validateCatalogue();
  const lines = [
    `ashen-wilds game-server`,
    `protocol v${PROTOCOL_VERSION} | save schema v${SAVE_SCHEMA_VERSION} | generator v${GENERATOR_VERSION} | catalogue v${CATALOGUE_VERSION}`,
    `tick ${SIMULATION.serverTickHz} Hz | snapshots ${SIMULATION.snapshotHz} Hz | players ${SIMULATION.minPlayersPerWorld}-${SIMULATION.maxPlayersPerWorld}`,
    ...problems.map((p) => `catalogue problem: ${p}`),
  ];
  return { ok: problems.length === 0, lines };
}
