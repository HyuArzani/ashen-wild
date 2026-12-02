import type { CharacterId } from '@ashen/game-data';

export interface UserRecord {
  id: string;
  /** Lowercased; null for guests. */
  email: string | null;
  passwordHash: string | null;
  displayName: string;
  characterId: CharacterId;
  isGuest: boolean;
  createdAt: number;
}

export interface SessionRecord {
  user: UserRecord;
  expiresAt: number;
}

export class EmailTakenError extends Error {
  constructor() {
    super('email already registered');
  }
}

/** Account service storage. The account service is the only writer of these tables. */
export interface UserStore {
  readonly label: string;
  /** Throws EmailTakenError when the email is already registered. */
  createUser(input: Omit<UserRecord, 'id' | 'createdAt'>): Promise<UserRecord>;
  findById(id: string): Promise<UserRecord | null>;
  findByEmail(email: string): Promise<UserRecord | null>;
  /** Sets email and password on a guest row in place; null when the user is gone or not a guest. Throws EmailTakenError. */
  upgradeGuest(id: string, email: string, passwordHash: string): Promise<UserRecord | null>;
  updateProfile(id: string, patch: { displayName?: string; characterId?: CharacterId }): Promise<UserRecord | null>;
  createSession(userId: string, tokenHash: string, expiresAt: number): Promise<void>;
  /** Expired sessions are not returned. */
  findSession(tokenHash: string, now: number): Promise<SessionRecord | null>;
  extendSession(tokenHash: string, expiresAt: number): Promise<void>;
  deleteSession(tokenHash: string): Promise<void>;
  close(): Promise<void>;
}
