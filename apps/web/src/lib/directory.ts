import { ISLAND_TEMPLATE_BY_ID, type IslandTemplateId } from '@ashen/game-data';
import { JoinCodeSchema, type ServerErrorCode, type WorldErrorCode, type WorldRow } from '@ashen/protocol';

/**
 * Pure directory logic: status derivation, wording, and the visibility-aware
 * refresh timer. No React, no fetch; everything here is unit tested.
 */

export type WorldFailureCode = WorldErrorCode | 'network' | 'bad_response';
export type WorldStatusKind = 'open' | 'full' | 'aftermath';

export interface DirectoryStatus {
  kind: WorldStatusKind;
  label: string;
  /** File under public/assets/ui/directory_icons. */
  icon: string;
}

/** "Full" is derived (online >= maxPlayers), never stored. Aftermath wins: the world has ended its run. */
export function worldStatus(row: Pick<WorldRow, 'online' | 'maxPlayers' | 'status'>): DirectoryStatus {
  if (row.status === 'aftermath') return { kind: 'aftermath', label: 'Aftermath', icon: 'status_aftermath.svg' };
  if (row.online >= row.maxPlayers) return { kind: 'full', label: 'Full', icon: 'status_full.svg' };
  return { kind: 'open', label: 'Open', icon: 'status_open.svg' };
}

export const isWorldFull = (row: Pick<WorldRow, 'online' | 'maxPlayers' | 'status'>): boolean => worldStatus(row).kind === 'full';

/** Reason shown beside a disabled Join; null when the world has a free slot. */
export function fullReason(row: Pick<WorldRow, 'online' | 'maxPlayers' | 'status'>): string | null {
  return isWorldFull(row) ? `World is full, ${row.online}/${row.maxPlayers} players online` : null;
}

export interface WorldMessageContext {
  world?: Pick<WorldRow, 'online' | 'maxPlayers'>;
  lookup?: boolean;
}

/** Player-facing text for every HTTP failure; the words carry the status, never colour. */
export function describeWorldError(code: WorldFailureCode, context: WorldMessageContext = {}): string {
  switch (code) {
    case 'invalid_input':
      return 'Check the form and try again.';
    case 'unauthenticated':
      return 'Your sign-in has ended. Sign in again to continue.';
    case 'guest_forbidden':
      return 'Guests can join worlds but not create them. Create an account to host your own.';
    case 'world_not_found':
      return context.lookup ? 'No private world has that code. Check it with the owner and try again.' : 'That world no longer exists. Refresh the list.';
    case 'world_full':
      return context.world ? `World is full, ${context.world.online}/${context.world.maxPlayers} players online. Try again when someone leaves.` : 'World is full. Try again when someone leaves.';
    case 'banned':
      return 'You cannot join this world.';
    case 'bad_code':
      return 'That code does not match this private world.';
    case 'rate_limited':
      return 'Too many attempts. Wait a few minutes, then try again.';
    case 'network':
      return 'Could not reach the server. Check your connection and try again.';
    case 'internal':
    case 'bad_response':
      return 'Something went wrong on our side. Try again in a moment.';
  }
}

/** Hello rejections that send the player back to the directory with a message (`/home?refused=<code>`). */
export const HELLO_REFUSAL_CODES = ['WORLD_FULL', 'NOT_A_MEMBER', 'BANNED', 'WORLD_NOT_FOUND'] as const satisfies readonly ServerErrorCode[];
export type HelloRefusalCode = (typeof HELLO_REFUSAL_CODES)[number];

export function isHelloRefusal(code: string): code is HelloRefusalCode {
  return (HELLO_REFUSAL_CODES as readonly string[]).includes(code);
}

export function describeHelloRefusal(code: string | undefined): string | null {
  switch (code) {
    case 'WORLD_FULL':
      return 'World is full, every slot is taken by another player online. Try again when someone leaves.';
    case 'NOT_A_MEMBER':
      return 'You have not joined that world yet. Pick it from the list and choose Join.';
    case 'BANNED':
      return 'You cannot join this world.';
    case 'WORLD_NOT_FOUND':
      return 'That world no longer exists.';
    default:
      return null;
  }
}

/** Mirrors the join code alphabet: no O, 0, I or 1. */
const JOIN_CODE_EXCLUDED = /[OI01]/;

/** Why a partially typed code can never be valid, or null while it still could be. */
export function joinCodeProblem(code: string): string | null {
  const bad = code.match(JOIN_CODE_EXCLUDED);
  if (bad) return `Codes never contain ${bad[0]}. Check for a look-alike: O vs Q, 0 vs D, I vs L, 1 vs 7.`;
  if (code.length === 6 && !JoinCodeSchema.safeParse(code).success) return 'That is not a valid code.';
  return null;
}

export const normaliseCode = (raw: string): string => raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "just now", "5 min", "3 h", "2 d", "6 w", "4 mo" for an elapsed time. */
export function formatAge(from: number, now: number): string {
  const ms = Math.max(0, now - from);
  if (ms < MINUTE) return 'just now';
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)} h`;
  if (ms < 14 * DAY) return `${Math.floor(ms / DAY)} d`;
  if (ms < 60 * DAY) return `${Math.floor(ms / (7 * DAY))} w`;
  return `${Math.floor(ms / (30 * DAY))} mo`;
}

export const worldAge = (createdAt: number, now: number): string => {
  const age = formatAge(createdAt, now);
  return age === 'just now' ? 'created just now' : `${age} old`;
};

export const lastPlayedText = (lastPlayedAt: number | null | undefined, now: number): string => {
  if (!lastPlayedAt) return 'not played yet';
  const age = formatAge(lastPlayedAt, now);
  return age === 'just now' ? 'played just now' : `played ${age} ago`;
};

/** "hearth_isle" -> "Hearth Isle"; island ids are opaque, so unknown shapes are still readable. */
export function islandLabel(islandId: string): string {
  return islandId
    .split(/[_\-:]/)
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * The island's real name ("Hearth Isle") from the world's plan when the caller has it (an in-world session does).
 * A directory row carries only an island id, not the plan, so without one the name is positional: island_0 is
 * always Hearth Isle, any other is "Island 3" by its place in the archipelago. Unknown id shapes stay readable.
 */
export function islandDisplayName(islandId: string, plan?: readonly { islandId: string; templateId: IslandTemplateId }[]): string {
  const templateId = plan?.find((p) => p.islandId === islandId)?.templateId;
  if (templateId) return ISLAND_TEMPLATE_BY_ID[templateId].name;
  if (islandId === 'island_0') return ISLAND_TEMPLATE_BY_ID.hearth_isle.name;
  const m = /^island_(\d+)$/.exec(islandId);
  return m ? `Island ${Number(m[1]) + 1}` : islandLabel(islandId);
}

/** "4 islands" for the directory row and join sheet; rows from before M13 omit the count, which is 2. */
export function islandCountText(row: Pick<WorldRow, 'islandCount'>): string {
  const n = row.islandCount ?? 2;
  return `${n} islands`;
}

export const AUTO_REFRESH_MS = 15_000;

interface VisibilityDoc {
  readonly visibilityState: string;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

/**
 * Calls `tick` every `ms` while the page is visible. Hidden pages stop the
 * timer; becoming visible again refreshes at once, then resumes the interval.
 * Returns a stop function that clears the timer and the listener.
 */
export function startVisibleInterval(tick: () => void, ms: number, doc: VisibilityDoc = document): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;
  const stopTimer = (): void => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  const startTimer = (): void => {
    stopTimer();
    timer = setInterval(tick, ms);
  };
  const onVisibility = (): void => {
    if (doc.visibilityState === 'visible') {
      tick();
      startTimer();
    } else stopTimer();
  };
  if (doc.visibilityState === 'visible') startTimer();
  doc.addEventListener('visibilitychange', onVisibility);
  return () => {
    stopTimer();
    doc.removeEventListener('visibilitychange', onVisibility);
  };
}
