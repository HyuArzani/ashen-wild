import { ISLAND_TEMPLATE_BY_ID, IslandTemplateIdSchema, type IslandTemplateId } from '@ashen/game-data';
import { WorldIdSchema } from '@ashen/game-core';
import type { AuthUser } from '@ashen/protocol';
import { LocalSession } from './LocalSession';
import { NetSession } from './NetSession';
import type { GameRuntime } from './runtime';
import type { GameSession } from './session';

/**
 * Builds the session the scene drives from the /play query string.
 * `?world=<id>` joins a directory world (the directory has already called
 * POST /api/worlds/:id/join). `?mode=solo` is the local simulation kept for
 * the perf probe and tests; nothing in the UI links to it.
 */

/** Port the game server listens on when no explicit URL is configured. */
export const DEFAULT_SERVER_PORT = 8787;

/**
 * NEXT_PUBLIC_ASHEN_SERVER_URL wins when set at build time. Otherwise the game
 * server is assumed to run on the same host that served the page, so a Docker
 * deployment opened from another machine (http://192.168.1.20:3000) connects to
 * ws://192.168.1.20:8787 without a rebuild; https pages use wss.
 */
export function serverUrl(): string {
  const configured = process.env.NEXT_PUBLIC_ASHEN_SERVER_URL;
  if (configured && configured.length > 0) return configured;
  if (typeof window === 'undefined') return `ws://localhost:${DEFAULT_SERVER_PORT}`;
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${scheme}://${window.location.hostname}:${DEFAULT_SERVER_PORT}`;
}

export type SessionParams = { mode: 'solo'; seed: number; templateId: IslandTemplateId; fresh: boolean } | { mode: 'world'; worldId: string };

export function parseTemplate(raw: string | null): IslandTemplateId {
  const parsed = IslandTemplateIdSchema.safeParse(raw);
  return parsed.success && ISLAND_TEMPLATE_BY_ID[parsed.data].mvp ? parsed.data : 'hearth_isle';
}

export function parseSessionParams(params: URLSearchParams): SessionParams | { mode: 'invalid'; message: string } {
  if (params.get('mode') === 'solo') {
    return { mode: 'solo', seed: Number(params.get('seed') ?? '1') >>> 0, templateId: parseTemplate(params.get('island')), fresh: params.get('new') === '1' };
  }
  const worldId = WorldIdSchema.safeParse(params.get('world'));
  if (!worldId.success) return { mode: 'invalid', message: 'No world was chosen. Pick one from the world directory.' };
  return { mode: 'world', worldId: worldId.data };
}

/** `user` is the signed-in account: solo uses its character and name, online hellos are identified by ticket only. */
export function createSessionForParams(params: SessionParams, runtime: GameRuntime, user: AuthUser): Promise<GameSession> {
  switch (params.mode) {
    case 'solo':
      return LocalSession.load({ seed: params.seed, templateId: params.templateId, characterId: user.characterId, displayName: user.displayName, fresh: params.fresh, runtime });
    case 'world':
      return NetSession.connect({ url: serverUrl(), runtime, join: { kind: 'world', worldId: params.worldId } });
  }
}
