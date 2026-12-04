import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { renameWithRetry } from './atomic-rename';
import { join } from 'node:path';
import { EmailTakenError, type SessionRecord, type UserRecord, type UserStore } from './store';

interface FileShape {
  users: UserRecord[];
  sessions: { tokenHash: string; userId: string; expiresAt: number }[];
}

/**
 * JSON-file user store (no Postgres needed). Pass no directory for a purely
 * in-memory store (tests). Writes are atomic renames; one process owns the file.
 */
export function createFileUserStore(dir?: string): UserStore {
  const path = dir ? join(dir, 'users.json') : null;
  let data: FileShape = { users: [], sessions: [] };
  if (path) {
    mkdirSync(dir as string, { recursive: true });
    try {
      data = JSON.parse(readFileSync(path, 'utf8')) as FileShape;
    } catch {
      // first run or unreadable file: start empty
    }
  }
  const persist = (): void => {
    if (!path) return;
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
    renameWithRetry(tmp, path);
  };
  const byId = (id: string): UserRecord | undefined => data.users.find((u) => u.id === id);
  const emailTaken = (email: string, exceptId?: string): boolean => data.users.some((u) => u.email === email && u.id !== exceptId);

  return {
    label: path ? `users file ${path}` : 'users in memory',
    async createUser(input) {
      if (input.email !== null && emailTaken(input.email)) throw new EmailTakenError();
      const user: UserRecord = { ...input, id: randomUUID(), createdAt: Date.now() };
      data.users.push(user);
      persist();
      return { ...user };
    },
    async findById(id) {
      const u = byId(id);
      return u ? { ...u } : null;
    },
    async findByEmail(email) {
      const u = data.users.find((x) => x.email === email);
      return u ? { ...u } : null;
    },
    async upgradeGuest(id, email, passwordHash) {
      const u = byId(id);
      if (!u || !u.isGuest) return null;
      if (emailTaken(email, id)) throw new EmailTakenError();
      Object.assign(u, { email, passwordHash, isGuest: false });
      persist();
      return { ...u };
    },
    async updateProfile(id, patch) {
      const u = byId(id);
      if (!u) return null;
      if (patch.displayName !== undefined) u.displayName = patch.displayName;
      if (patch.characterId !== undefined) u.characterId = patch.characterId;
      persist();
      return { ...u };
    },
    async createSession(userId, tokenHash, expiresAt) {
      data.sessions.push({ tokenHash, userId, expiresAt });
      persist();
    },
    async findSession(tokenHash, now): Promise<SessionRecord | null> {
      const s = data.sessions.find((x) => x.tokenHash === tokenHash);
      if (!s || s.expiresAt <= now) return null;
      const user = byId(s.userId);
      return user ? { user: { ...user }, expiresAt: s.expiresAt } : null;
    },
    async extendSession(tokenHash, expiresAt) {
      const s = data.sessions.find((x) => x.tokenHash === tokenHash);
      if (s) {
        s.expiresAt = expiresAt;
        persist();
      }
    },
    async deleteSession(tokenHash) {
      data.sessions = data.sessions.filter((x) => x.tokenHash !== tokenHash);
      persist();
    },
    async close() {},
  };
}
