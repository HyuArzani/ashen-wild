import { ISLAND_TEMPLATE_BY_ID, IslandTemplateIdSchema, type IslandTemplateId } from '@ashen/game-data';
import { JoinCodeSchema, type AuthUser } from '@ashen/protocol';
import { LocalSession } from './LocalSession';
import { NetSession } from './NetSession';
import type { GameRuntime } from './runtime';
import type { GameSession } from './session';

/**
 * Builds the session the scene drives from the /play query string:
 * solo (local simulation), host (create an online room) or join (by code).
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

export type SessionParams =
  | { mode: 'solo'; seed: number; templateId: IslandTemplateId; fresh: boolean }
  | { mode: 'host'; seed: number; templateId: IslandTemplateId }
  | { mode: 'join'; code: string };

export function parseTemplate(raw: string | null): IslandTemplateId {
  const parsed = IslandTemplateIdSchema.safeParse(raw);
  return parsed.success && ISLAND_TEMPLATE_BY_ID[parsed.data].mvp ? parsed.data : 'hearth_isle';
}

export function parseSessionParams(params: URLSearchParams): SessionParams | { mode: 'invalid'; message: string } {
  const mode = params.get('mode');
  if (mode === 'join') {
    const code = JoinCodeSchema.safeParse((params.get('code') ?? '').toUpperCase());
    if (!code.success) return { mode: 'invalid', message: 'That join code is not valid. Codes are 6 letters or digits.' };
    return { mode: 'join', code: code.data };
  }
  const seed = Number(params.get('seed') ?? '1') >>> 0;
  const templateId = parseTemplate(params.get('island'));
  if (mode === 'host') return { mode: 'host', seed, templateId };
  return { mode: 'solo', seed, templateId, fresh: params.get('new') === '1' };
}

/** `user` is the signed-in account: solo uses its character and name, online hellos are identified by ticket only. */
export function createSessionForParams(params: SessionParams, runtime: GameRuntime, user: AuthUser): Promise<GameSession> {
  switch (params.mode) {
    case 'solo':
      return LocalSession.load({ seed: params.seed, templateId: params.templateId, characterId: user.characterId, displayName: user.displayName, fresh: params.fresh, runtime });
    case 'host':
      return NetSession.connect({ url: serverUrl(), runtime, join: { kind: 'create', seed: params.seed, templateId: params.templateId } });
    case 'join':
      return NetSession.connect({ url: serverUrl(), runtime, join: { kind: 'code', code: params.code } });
  }
}
