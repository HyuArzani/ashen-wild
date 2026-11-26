import { migrateWorldSave, type WorldSave } from '@ashen/protocol';

/**
 * Local prototype saves in IndexedDB (04 §6: IndexedDB for offline prototype
 * saves). Every read is schema-validated and migrated; corrupt entries are
 * reported, never thrown at the game loop.
 */
const DB = 'ashen-wilds';
const STORE = 'worlds';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
        t.oncomplete = () => db.close();
      }),
  );
}

export const worldKey = (seed: number, templateId: string): string => `world:${templateId}:${seed}`;

export async function loadWorld(key: string): Promise<{ ok: true; save: WorldSave } | { ok: false; error: string | null }> {
  try {
    const raw = await tx<unknown>('readonly', (s) => s.get(key));
    if (raw === undefined) return { ok: false, error: null };
    const migrated = migrateWorldSave(raw);
    return migrated.ok ? { ok: true, save: migrated.save } : { ok: false, error: migrated.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'save unavailable' };
  }
}

export async function storeWorld(key: string, save: WorldSave): Promise<boolean> {
  try {
    await tx('readwrite', (s) => s.put(save, key));
    return true;
  } catch {
    return false;
  }
}

export async function listWorlds(): Promise<string[]> {
  try {
    const keys = await tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys());
    return keys.map(String);
  } catch {
    return [];
  }
}

export async function deleteWorld(key: string): Promise<void> {
  try {
    await tx('readwrite', (s) => s.delete(key));
  } catch {
    // ignore
  }
}
