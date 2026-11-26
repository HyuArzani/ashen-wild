import { CharacterIdSchema, ISLAND_TEMPLATE_BY_ID, IslandTemplateIdSchema, type CharacterId, type IslandTemplateId } from '@ashen/game-data';
import { JoinCodeSchema } from '@ashen/protocol';
import { getDisplayName, getUserId } from '../lib/identity';
import { LocalSession } from './LocalSession';
import { NetSession } from './NetSession';
import type { GameRuntime } from './runtime';
import type { GameSession } from './session';

/**
 * Builds the session the scene drives from the /play query string:
 * solo (local simulation), host (create an online room) or join (by code).
 */

export const DEFAULT_SERVER_URL = 'ws://localhost:8787';

export function serverUrl(): string {
  const configured = process.env.NEXT_PUBLIC_ASHEN_SERVER_URL;
  return configured && configured.length > 0 ? configured : DEFAULT_SERVER_URL;
}

export type SessionParams =
  | { mode: 'solo'; seed: number; templateId: IslandTemplateId; characterId: CharacterId; fresh: boolean }
  | { mode: 'host'; seed: number; templateId: IslandTemplateId; characterId: CharacterId }
  | { mode: 'join'; code: string; characterId: CharacterId };

export function parseTemplate(raw: string | null): IslandTemplateId {
  const parsed = IslandTemplateIdSchema.safeParse(raw);
  return parsed.success && ISLAND_TEMPLATE_BY_ID[parsed.data].mvp ? parsed.data : 'hearth_isle';
}

export function parseCharacter(raw: string | null): CharacterId {
  const parsed = CharacterIdSchema.safeParse(raw);
  return parsed.success ? parsed.data : 'rowan';
}

export function parseSessionParams(params: URLSearchParams): SessionParams | { mode: 'invalid'; message: string } {
  const characterId = parseCharacter(params.get('character'));
  const mode = params.get('mode');
  if (mode === 'join') {
    const code = JoinCodeSchema.safeParse((params.get('code') ?? '').toUpperCase());
    if (!code.success) return { mode: 'invalid', message: 'That join code is not valid. Codes are 6 letters or digits.' };
    return { mode: 'join', code: code.data, characterId };
  }
  const seed = Number(params.get('seed') ?? '1') >>> 0;
  const templateId = parseTemplate(params.get('island'));
  if (mode === 'host') return { mode: 'host', seed, templateId, characterId };
  return { mode: 'solo', seed, templateId, characterId, fresh: params.get('new') === '1' };
}

export function createSessionForParams(params: SessionParams, runtime: GameRuntime): Promise<GameSession> {
  switch (params.mode) {
    case 'solo':
      return LocalSession.load({ seed: params.seed, templateId: params.templateId, characterId: params.characterId, fresh: params.fresh, runtime });
    case 'host':
      return NetSession.connect({
        url: serverUrl(),
        runtime,
        join: { kind: 'create', userId: getUserId(), displayName: getDisplayName(), characterId: params.characterId, seed: params.seed, templateId: params.templateId },
      });
    case 'join':
      return NetSession.connect({
        url: serverUrl(),
        runtime,
        join: { kind: 'code', userId: getUserId(), code: params.code, displayName: getDisplayName(), characterId: params.characterId },
      });
  }
}
