import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { renameWithRetry } from '@ashen/accounts';
import { join } from 'node:path';
import { migrateWorldSave, type WorldSave } from '@ashen/protocol';

/**
 * World save persistence (04 §6), keyed by directory world id. The room is the
 * only writer. Async so a database can sit behind it; the server picks the
 * implementation from the environment (see store-config.ts).
 */
export interface WorldSaveStore {
  /** Human-readable target for logs, e.g. a directory or a redacted database URL. */
  readonly label: string;
  /** Null when no save exists yet; the room then generates the world from the stored seed. */
  load(worldId: string): Promise<WorldSave | null>;
  save(worldId: string, save: WorldSave): Promise<void>;
  /** Releases connections. Safe to call more than once. */
  close(): Promise<void>;
}

/** Parses stored JSON through the save migration chain; anything unreadable loads as "no save". */
export function decodeSave(json: unknown): WorldSave | null {
  const migrated = migrateWorldSave(json);
  return migrated.ok ? migrated.save : null;
}

/** One JSON document per world under `<dir>/saves`. Default when no database is configured. */
export function createFileSaveStore(dir: string): WorldSaveStore & { readonly dir: string } {
  const saves = join(dir, 'saves');
  mkdirSync(saves, { recursive: true });
  const pathFor = (worldId: string): string => join(saves, `${encodeURIComponent(worldId)}.json`);
  return {
    dir,
    label: `files ${dir}`,
    async load(worldId) {
      try {
        return decodeSave(JSON.parse(readFileSync(pathFor(worldId), 'utf8')));
      } catch {
        return null;
      }
    },
    async save(worldId, save) {
      const path = pathFor(worldId);
      const tmp = `${path}.tmp`;
      writeFileSync(tmp, JSON.stringify(save));
      renameWithRetry(tmp, path);
    },
    async close() {},
  };
}
