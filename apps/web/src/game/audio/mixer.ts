import type { DayPhase } from '@ashen/game-core';
import type { IslandBiome } from '@ashen/game-data';
import type { AudioSettings } from '../../lib/settings';
import type { GameEvent } from '../runtime';

/**
 * Pure audio policy: channel gains, the adaptive music state machine, the
 * event-to-cue mapping and spam throttling. No Web Audio here so it is
 * unit-testable in node (02 §14 for the required cues).
 */

export type Channel = 'music' | 'ambience' | 'effects';

export type MusicState = 'exploration' | 'dusk' | 'night' | 'boss';

export type SoundName =
  | 'gather'
  | 'gather_deplete'
  | 'craft'
  | 'invalid'
  | 'damage'
  | 'starving'
  | 'telegraph'
  | 'swing'
  | 'hit'
  | 'enemy_attack'
  | 'enemy_died'
  | 'death'
  | 'respawn'
  | 'dodge'
  | 'ability'
  | 'eat'
  | 'tool_break'
  | 'place'
  | 'cache'
  | 'travel'
  | 'dusk_bell'
  | 'dawn_bell'
  | 'ui_open'
  | 'ui_close'
  | 'ui_select'
  | 'discovery';

export interface Cue {
  sound: SoundName;
  /** 0..1 multiplier applied on top of the effects channel. */
  gain: number;
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Final linear gain for a channel: master times the channel slider. */
export function channelGain(settings: AudioSettings, channel: Channel): number {
  return clamp01(settings.master) * clamp01(settings[channel]);
}

/** Master at zero means the AudioContext can be suspended to save CPU. */
export function shouldSuspend(settings: AudioSettings): boolean {
  return clamp01(settings.master) <= 0;
}

/** Danger overrides the clock; otherwise dawn and day are calm, dusk warns, night is tense. */
/** M14: standing in the arena of a boss that is in a fight outranks everything; it ends the moment the fight does or the player leaves. */
export function nextMusicState(phase: DayPhase, inDanger: boolean, bossFight = false): MusicState {
  if (bossFight) return 'boss';
  if (inDanger || phase === 'night') return 'night';
  if (phase === 'dusk') return 'dusk';
  return 'exploration';
}

/** How long a combat event keeps the danger layer up without further events. */
export const DANGER_HOLD_MS = 8000;

/** Minimum spacing between two plays of the same sound, so spammed events do not stack. */
export const THROTTLE_MS: Readonly<Record<SoundName, number>> = {
  gather: 90,
  gather_deplete: 90,
  craft: 120,
  invalid: 150,
  damage: 120,
  starving: 4000,
  telegraph: 200,
  swing: 80,
  hit: 80,
  enemy_attack: 120,
  enemy_died: 100,
  death: 500,
  respawn: 500,
  dodge: 150,
  ability: 200,
  eat: 200,
  tool_break: 300,
  place: 100,
  cache: 300,
  travel: 1000,
  dusk_bell: 5000,
  dawn_bell: 5000,
  ui_open: 60,
  ui_close: 60,
  ui_select: 40,
  discovery: 800,
};

/** Returns `allow(sound, nowMs)`: true when the sound's cooldown has elapsed since its last allowed play. */
export function createThrottle(intervals: Readonly<Record<SoundName, number>> = THROTTLE_MS): (sound: SoundName, now: number) => boolean {
  const last = new Map<SoundName, number>();
  return (sound, now) => {
    const prev = last.get(sound);
    if (prev !== undefined && now - prev < intervals[sound]) return false;
    last.set(sound, now);
    return true;
  };
}

/** Remote players' feedback is either silent or a quieter, positionless variant. */
const REMOTE_GAIN = 0.35;

/** Maps a game event to the cue it should trigger, or null for silence. Discovery is handled by the music layer, not here. */
export function cueForEvent(e: GameEvent): Cue | null {
  if (e.kind === 'ui') {
    switch (e.name) {
      case 'open':
        return { sound: 'ui_open', gain: 1 };
      case 'close':
        return { sound: 'ui_close', gain: 1 };
      case 'invalid':
        return { sound: 'invalid', gain: 1 };
      case 'select':
        return { sound: 'ui_select', gain: 1 };
      case 'place':
        return { sound: 'place', gain: 1 };
    }
  }
  if (e.kind === 'scene') return e.name === 'travel' ? { sound: 'travel', gain: 1 } : null;
  const { event, self } = e;
  const own = (sound: SoundName, remoteGain: number | null = null): Cue | null => (self ? { sound, gain: 1 } : remoteGain === null ? null : { sound, gain: remoteGain });
  switch (event.type) {
    case 'node:harvested':
      return own(event.depleted ? 'gather_deplete' : 'gather', REMOTE_GAIN);
    case 'craft:completed':
      return own('craft');
    case 'command:rejected':
      return event.reason === 'DUPLICATE_COMMAND' ? null : own('invalid');
    case 'player:damaged':
    case 'hazard:damaged':
      return own('damage', REMOTE_GAIN);
    case 'player:starving':
      return own('starving');
    case 'player:attacked':
      return own(event.hitEntityIds.length > 0 ? 'hit' : 'swing', REMOTE_GAIN);
    case 'player:dodged':
      return own('dodge');
    case 'player:ability':
      return own('ability', REMOTE_GAIN);
    case 'player:ate':
      return own('eat');
    case 'player:died':
      return own('death');
    case 'player:respawned':
      return own('respawn');
    case 'tool:broke':
      return own('tool_break');
    case 'structure:placed':
      return own('place', REMOTE_GAIN);
    case 'cache:recovered':
      return own('cache');
    case 'enemy:telegraph':
    case 'boss:telegraph':
      return { sound: 'telegraph', gain: 1 };
    case 'boss:phase':
      return { sound: 'enemy_attack', gain: 1 };
    case 'boss:defeated':
      return { sound: 'enemy_died', gain: 1 };
    case 'enemy:attack':
      return { sound: 'enemy_attack', gain: 1 };
    case 'enemy:died':
      return { sound: 'enemy_died', gain: 1 };
    case 'clock:phase':
      return event.phase === 'dusk' ? { sound: 'dusk_bell', gain: 1 } : event.phase === 'dawn' ? { sound: 'dawn_bell', gain: 1 } : null;
    default:
      return null;
  }
}

/** True for own events that should play the discovery stinger (milestones, recipes, skills). */
export function isDiscovery(e: GameEvent): boolean {
  if (e.kind !== 'sim' || !e.self) return false;
  return e.event.type === 'player:milestone' || e.event.type === 'player:recipe_unlocked' || e.event.type === 'player:skill';
}

/** True for events that raise the danger layer; false for the ones that clear it; null when irrelevant. */
export function dangerSignal(e: GameEvent): boolean | null {
  if (e.kind !== 'sim') return null;
  switch (e.event.type) {
    case 'enemy:telegraph':
    case 'enemy:attack':
      return true;
    case 'player:damaged':
      return e.self && e.event.sourceEntityId !== null ? true : null;
    case 'enemy:died':
    case 'enemy:retreat':
      return false;
    default:
      return null;
  }
}

export interface AmbienceProfile {
  wind: number;
  waves: number;
  birds: number;
  crickets: number;
  /** Low croaks of the marsh (Murkmire), loudest at night. */
  frogs: number;
  /** Sparse glassy ice ticks (Frostglass). */
  chimes: number;
  /** Deep ground rumble loop (Cinder). */
  rumble: number;
  /** Dry ember crackle (Cinder). */
  crackle: number;
}

/**
 * Island loop mix per biome and time of day (02 §14, M13). Synthesised only (ADR 0003).
 * Temperate is the coastal Hearth, woodland the forested Greenveil; the new biomes are
 * told apart by what they add: frogs, ice ticks, rumble and crackle.
 */
export function ambienceProfile(biome: IslandBiome, phase: DayPhase): AmbienceProfile {
  const night = phase === 'night';
  const dim = phase === 'dusk' || phase === 'dawn';
  const none = { frogs: 0, chimes: 0, rumble: 0, crackle: 0 };
  switch (biome) {
    case 'woodland':
      return { ...none, wind: 0.35, waves: 0.2, birds: night ? 0 : dim ? 0.4 : 0.8, crickets: night ? 0.8 : phase === 'dusk' ? 0.3 : 0 };
    case 'swamp':
      return { ...none, wind: 0.2, waves: 0.15, birds: night ? 0 : dim ? 0.1 : 0.2, crickets: 0, frogs: night ? 0.9 : dim ? 0.6 : 0.2 };
    case 'frost':
      return { ...none, wind: 0.95, waves: 0.25, birds: 0, crickets: 0, chimes: night ? 0.7 : 0.45 };
    case 'volcanic':
      return { ...none, wind: 0.3, waves: 0.3, birds: 0, crickets: 0, rumble: night ? 0.9 : 0.7, crackle: night ? 0.8 : 0.5 };
    case 'temperate':
      return { ...none, wind: 0.6, waves: 0.5, birds: night ? 0 : dim ? 0.25 : 0.5, crickets: night ? 0.5 : phase === 'dusk' ? 0.3 : 0 };
  }
}

