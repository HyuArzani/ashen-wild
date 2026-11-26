import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { migrateWorldSave, type WorldSave } from '@ashen/protocol';

/**
 * Prototype persistence (04 §6): one JSON document per world under the data
 * directory, keyed by template and seed. PostgreSQL replaces this in M8+.
 */

export interface WorldStore {
  readonly dir: string;
  load(templateId: string, seed: number): WorldSave | null;
  save(templateId: string, seed: number, save: WorldSave): void;
}

export const worldFileName = (templateId: string, seed: number): string => `world_${templateId}_${seed}.json`;

export function createWorldStore(dir: string): WorldStore {
  mkdirSync(dir, { recursive: true });
  return {
    dir,
    load(templateId, seed) {
      const path = join(dir, worldFileName(templateId, seed));
      let raw: string;
      try {
        raw = readFileSync(path, 'utf8');
      } catch {
        return null;
      }
      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        return null;
      }
      const migrated = migrateWorldSave(json);
      return migrated.ok ? migrated.save : null;
    },
    save(templateId, seed, save) {
      const path = join(dir, worldFileName(templateId, seed));
      const tmp = `${path}.tmp`;
      writeFileSync(tmp, JSON.stringify(save));
      renameSync(tmp, path);
    },
  };
}
