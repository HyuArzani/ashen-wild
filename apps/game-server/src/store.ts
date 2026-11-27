import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { migrateWorldSave, type WorldSave } from '@ashen/protocol';

/**
 * World persistence (04 §6). Async so a database can sit behind it; the
 * server picks the implementation from the environment (see store-config.ts).
 */
export interface WorldStore {
  /** Human-readable target for logs, e.g. a directory or a redacted database URL. */
  readonly label: string;
  load(templateId: string, seed: number): Promise<WorldSave | null>;
  save(templateId: string, seed: number, save: WorldSave): Promise<void>;
  /** Releases connections. Safe to call more than once. */
  close(): Promise<void>;
}

export const worldFileName = (templateId: string, seed: number): string => `world_${templateId}_${seed}.json`;

/** Parses stored JSON through the save migration chain; anything unreadable loads as "no save". */
export function decodeSave(json: unknown): WorldSave | null {
  const migrated = migrateWorldSave(json);
  return migrated.ok ? migrated.save : null;
}

/** One JSON document per world under a directory. Default when no database is configured. */
export function createFileWorldStore(dir: string): WorldStore & { readonly dir: string } {
  mkdirSync(dir, { recursive: true });
  return {
    dir,
    label: `files ${dir}`,
    async load(templateId, seed) {
      let raw: string;
      try {
        raw = readFileSync(join(dir, worldFileName(templateId, seed)), 'utf8');
      } catch {
        return null;
      }
      try {
        return decodeSave(JSON.parse(raw));
      } catch {
        return null;
      }
    },
    async save(templateId, seed, save) {
      const path = join(dir, worldFileName(templateId, seed));
      const tmp = `${path}.tmp`;
      writeFileSync(tmp, JSON.stringify(save));
      renameSync(tmp, path);
    },
    async close() {},
  };
}
