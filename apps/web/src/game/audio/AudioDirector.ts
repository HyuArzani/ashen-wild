import type { DayPhase } from '@ashen/game-core';
import type { IslandBiome } from '@ashen/game-data';
import type { GameEvent, GameRuntime } from '../runtime';
import { DANGER_HOLD_MS, THROTTLE_MS, ambienceProfile, channelGain, createThrottle, cueForEvent, dangerSignal, isDiscovery, nextMusicState, shouldSuspend, type MusicState, type SoundName } from './mixer';
import { MAJOR_PENTATONIC, MINOR_PENTATONIC, createNoiseBuffer, createNoiseLayer, createPad, midiToFreq, playNoise, playTone, rampGain, scaleFreq, type Layer } from './synth';

/**
 * Runs the synthesised soundtrack for one play session: ambience loops per
 * island and phase, adaptive music (exploration / dusk / night) with
 * crossfades, a discovery stinger and one-shot feedback cues (02 §14).
 * `start()` must follow a user gesture. Without an AudioContext everything
 * is a no-op.
 */

const CROSSFADE_S = 2.5;
const MUSIC_TICK_MS = 250;
const LOOKAHEAD_S = 0.6;

interface MusicProfile {
  rootMidi: number;
  scale: readonly number[];
  /** Seconds between motif notes, min and max. */
  gap: [number, number];
  /** Chance a tick with a due note actually plays one (sparseness). */
  density: number;
  noteGain: number;
}

const MUSIC: Readonly<Record<MusicState, MusicProfile>> = {
  exploration: { rootMidi: 69, scale: MAJOR_PENTATONIC, gap: [1.8, 3.6], density: 0.8, noteGain: 0.16 },
  dusk: { rootMidi: 64, scale: MINOR_PENTATONIC, gap: [2.4, 4.2], density: 0.6, noteGain: 0.13 },
  night: { rootMidi: 57, scale: MINOR_PENTATONIC, gap: [3, 6], density: 0.5, noteGain: 0.1 },
  // M14 boss fight: low, dense, driven by the same pulse as the night with a faster beat
  boss: { rootMidi: 52, scale: MINOR_PENTATONIC, gap: [0.9, 1.8], density: 0.85, noteGain: 0.13 },
};

type AudioContextCtor = new () => AudioContext;

function resolveAudioContext(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  if (typeof AudioContext !== 'undefined') return AudioContext;
  return (window as Window & { webkitAudioContext?: AudioContextCtor }).webkitAudioContext ?? null;
}

export class AudioDirector {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private music!: GainNode;
  private ambience!: GainNode;
  private effects!: GainNode;
  private noise!: AudioBuffer;
  private pads: Record<MusicState, Layer> | null = null;
  private loops: { wind: Layer; waves: Layer; rumble: Layer } | null = null;
  private state: MusicState = 'exploration';
  private phase: DayPhase = 'day';
  private biome: IslandBiome = 'temperate';
  private bossFight = false;
  private dangerUntil = 0;
  private nextNoteAt = 0;
  private nextChirpAt = 0;
  private nextCricketAt = 0;
  private nextFrogAt = 0;
  private nextChimeAt = 0;
  private nextCrackleAt = 0;
  private nextPulseAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly allow = createThrottle(THROTTLE_MS);
  private readonly unsubscribe: (() => void)[] = [];
  private started = false;
  private disposed = false;

  constructor(private readonly runtime: GameRuntime) {}

  /** Creates and resumes the AudioContext. Call from a user gesture handler. */
  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    const Ctor = resolveAudioContext();
    if (!Ctor) return;
    let ctx: AudioContext;
    try {
      ctx = new Ctor();
    } catch {
      return;
    }
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.music = ctx.createGain();
    this.ambience = ctx.createGain();
    this.effects = ctx.createGain();
    this.music.connect(this.master);
    this.ambience.connect(this.master);
    this.effects.connect(this.master);
    this.master.connect(ctx.destination);
    this.noise = createNoiseBuffer(ctx, 2);
    this.buildMusic(ctx);
    this.buildAmbience(ctx);

    const hud = this.runtime.hud.get();
    this.phase = hud.phase;
    this.biome = hud.biome;
    this.applySettings();
    this.applyAmbience(0.01);
    this.bossFight = hud.bossFight;
    this.setMusicState(nextMusicState(this.phase, false, this.bossFight), 0.01);

    this.unsubscribe.push(this.runtime.onEvent((e) => this.onEvent(e)));
    this.unsubscribe.push(this.runtime.settings.subscribe(() => this.applySettings()));
    this.unsubscribe.push(
      this.runtime.hud.subscribe(() => {
        const h = this.runtime.hud.get();
        if (h.phase === this.phase && h.biome === this.biome && h.bossFight === this.bossFight) return;
        this.phase = h.phase;
        this.biome = h.biome;
        this.bossFight = h.bossFight;
        this.applyAmbience(CROSSFADE_S);
        this.updateMusicState();
      }),
    );
    this.timer = setInterval(() => this.tick(), MUSIC_TICK_MS);
    this.resume();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const u of this.unsubscribe) u();
    this.unsubscribe.length = 0;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    if (this.pads) for (const p of Object.values(this.pads)) p.stop();
    if (this.loops) {
      this.loops.wind.stop();
      this.loops.waves.stop();
      this.loops.rumble.stop();
    }
    this.pads = null;
    this.loops = null;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }

  // ---- graph ---------------------------------------------------------------

  private buildMusic(ctx: AudioContext): void {
    const a3 = midiToFreq(57);
    const e3 = midiToFreq(52);
    const a2 = midiToFreq(45);
    this.pads = {
      exploration: createPad(ctx, this.music, [a3, a3 * 1.5, a3 * 2], { type: 'triangle', lowpass: 900, detuneCents: 5 }),
      dusk: createPad(ctx, this.music, [e3, e3 * 1.5, e3 * 2.4], { type: 'triangle', lowpass: 650, detuneCents: 8 }),
      night: createPad(ctx, this.music, [a2, a2 * 1.5, a2 * 3, a2 * 3.56], { type: 'triangle', lowpass: 420, detuneCents: 11 }),
      boss: createPad(ctx, this.music, [a2 * 0.75, a2 * 1.125, a2 * 2.25, a2 * 3.4], { type: 'sawtooth', lowpass: 380, detuneCents: 14 }),
    };
  }

  private buildAmbience(ctx: AudioContext): void {
    this.loops = {
      wind: createNoiseLayer(ctx, this.ambience, this.noise, { filter: 'lowpass', freq: 420, q: 0.5, lfoHz: 0.07, lfoDepth: 220 }),
      waves: createNoiseLayer(ctx, this.ambience, this.noise, { filter: 'bandpass', freq: 260, q: 0.6, lfoHz: 0.11, lfoDepth: 160 }),
      // Cinder's ground rumble: a very low band that only that biome brings up
      rumble: createNoiseLayer(ctx, this.ambience, this.noise, { filter: 'lowpass', freq: 90, q: 0.9, lfoHz: 0.05, lfoDepth: 30 }),
    };
  }

  private applySettings(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const audio = this.runtime.settings.get().audio;
    const now = ctx.currentTime;
    rampGain(this.music.gain, channelGain(audio, 'music') * 0.5, now, 0.15);
    rampGain(this.ambience.gain, channelGain(audio, 'ambience') * 0.6, now, 0.15);
    rampGain(this.effects.gain, channelGain(audio, 'effects') * 0.7, now, 0.15);
    if (shouldSuspend(audio)) {
      if (ctx.state === 'running') void ctx.suspend().catch(() => undefined);
    } else {
      this.resume();
    }
  }

  private resume(): void {
    const ctx = this.ctx;
    if (ctx && ctx.state !== 'running' && !shouldSuspend(this.runtime.settings.get().audio)) void ctx.resume().catch(() => undefined);
  }

  private applyAmbience(seconds: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.loops) return;
    const p = ambienceProfile(this.biome, this.phase);
    const now = ctx.currentTime;
    rampGain(this.loops.wind.level, p.wind * 0.5, now, seconds);
    rampGain(this.loops.waves.level, p.waves * 0.35, now, seconds);
    rampGain(this.loops.rumble.level, p.rumble * 0.5, now, seconds);
  }

  // ---- music state ---------------------------------------------------------

  private updateMusicState(): void {
    const inDanger = Date.now() < this.dangerUntil;
    this.setMusicState(nextMusicState(this.phase, inDanger, this.bossFight), CROSSFADE_S);
  }

  private setMusicState(next: MusicState, seconds: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.pads) return;
    const changed = next !== this.state;
    this.state = next;
    const now = ctx.currentTime;
    for (const key of Object.keys(this.pads) as MusicState[]) rampGain(this.pads[key].level, key === next ? 1 : 0, now, seconds);
    if (changed) this.nextNoteAt = now + 1.2;
  }

  // ---- events --------------------------------------------------------------

  private onEvent(e: GameEvent): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const danger = dangerSignal(e);
    if (danger === true) {
      this.dangerUntil = Date.now() + DANGER_HOLD_MS;
      this.updateMusicState();
    } else if (danger === false) {
      this.dangerUntil = 0;
      this.updateMusicState();
    }
    if (isDiscovery(e) && this.allow('discovery', Date.now())) this.stinger();
    const cue = cueForEvent(e);
    if (!cue || !this.allow(cue.sound, Date.now())) return;
    this.play(cue.sound, cue.gain);
  }

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (this.dangerUntil !== 0 && Date.now() >= this.dangerUntil) {
      this.dangerUntil = 0;
      this.updateMusicState();
    }
    const now = ctx.currentTime;
    const horizon = now + LOOKAHEAD_S;
    this.scheduleMotif(now, horizon);
    this.scheduleAmbientDetail(now, horizon);
  }

  /** Sparse pentatonic motif over the pad; the night state adds a slow low pulse. */
  private scheduleMotif(now: number, horizon: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const m = MUSIC[this.state];
    if (this.nextNoteAt < now) this.nextNoteAt = now + 0.2;
    while (this.nextNoteAt < horizon) {
      const at = this.nextNoteAt;
      this.nextNoteAt = at + m.gap[0] + Math.random() * (m.gap[1] - m.gap[0]);
      if (Math.random() > m.density) continue;
      const degree = Math.floor(Math.random() * 8) + (this.state === 'night' || this.state === 'boss' ? 0 : 3);
      const freq = scaleFreq(m.rootMidi, m.scale, degree);
      playTone(ctx, this.music, { freq, type: 'sine', start: at, duration: 1.4, attack: 0.02, release: 1.1, gain: m.noteGain });
      playTone(ctx, this.music, { freq: freq * 2, type: 'sine', start: at, duration: 0.8, attack: 0.01, release: 0.6, gain: m.noteGain * 0.25 });
    }
    if (this.state !== 'night' && this.state !== 'boss') return;
    const beat = this.state === 'boss' ? 1.1 : 2.2;
    if (this.nextPulseAt < now) this.nextPulseAt = now + 0.5;
    while (this.nextPulseAt < horizon) {
      const at = this.nextPulseAt;
      this.nextPulseAt = at + beat;
      playTone(ctx, this.music, { freq: 58, freqEnd: 40, type: 'sine', start: at, duration: 0.5, attack: 0.01, release: 0.4, gain: 0.22 });
    }
  }

  /** Daytime bird chirps and night crickets, weighted by the island profile. */
  private scheduleAmbientDetail(now: number, horizon: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const p = ambienceProfile(this.biome, this.phase);
    if (p.frogs > 0) {
      // low two-note croaks at irregular gaps
      if (this.nextFrogAt < now) this.nextFrogAt = now + 0.6;
      while (this.nextFrogAt < horizon) {
        const at = this.nextFrogAt;
        this.nextFrogAt = at + 0.9 + Math.random() * 3.2 * (1.3 - p.frogs);
        const base = 150 + Math.random() * 70;
        for (let i = 0; i < 2; i += 1) playTone(ctx, this.ambience, { freq: base, freqEnd: base * 0.7, type: 'triangle', start: at + i * 0.16, duration: 0.12, attack: 0.01, release: 0.08, gain: 0.07 * p.frogs, lowpass: 700 });
      }
    }
    if (p.chimes > 0) {
      // sparse high glassy ticks, like ice settling
      if (this.nextChimeAt < now) this.nextChimeAt = now + 1.5;
      while (this.nextChimeAt < horizon) {
        const at = this.nextChimeAt;
        this.nextChimeAt = at + 2.5 + Math.random() * 6 * (1.3 - p.chimes);
        const f = 1800 + Math.floor(Math.random() * 4) * 310;
        playTone(ctx, this.ambience, { freq: f, type: 'sine', start: at, duration: 0.7, attack: 0.004, release: 0.6, gain: 0.035 * p.chimes });
        playTone(ctx, this.ambience, { freq: f * 2.76, type: 'sine', start: at, duration: 0.3, attack: 0.002, release: 0.25, gain: 0.012 * p.chimes });
      }
    }
    if (p.crackle > 0) {
      if (this.nextCrackleAt < now) this.nextCrackleAt = now + 0.4;
      while (this.nextCrackleAt < horizon) {
        const at = this.nextCrackleAt;
        this.nextCrackleAt = at + 0.25 + Math.random() * 1.6 * (1.3 - p.crackle);
        playNoise(ctx, this.ambience, this.noise, { start: at, duration: 0.04, attack: 0.001, gain: 0.07 * p.crackle, filter: 'highpass', freq: 3000 + Math.random() * 2500 });
      }
    }
    if (p.birds > 0) {
      if (this.nextChirpAt < now) this.nextChirpAt = now + 1;
      while (this.nextChirpAt < horizon) {
        const at = this.nextChirpAt;
        this.nextChirpAt = at + 2.5 + Math.random() * 7 * (1.2 - p.birds);
        const base = 2200 + Math.random() * 1800;
        const notes = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < notes; i += 1) {
          const t = at + i * 0.11;
          playTone(ctx, this.ambience, { freq: base, freqEnd: base * (1 + (Math.random() - 0.4) * 0.4), type: 'sine', start: t, duration: 0.08, attack: 0.01, release: 0.05, gain: 0.05 * p.birds });
        }
      }
    }
    if (p.crickets > 0) {
      if (this.nextCricketAt < now) this.nextCricketAt = now + 0.3;
      while (this.nextCricketAt < horizon) {
        const at = this.nextCricketAt;
        this.nextCricketAt = at + 0.42 + Math.random() * 0.1;
        for (let i = 0; i < 3; i += 1) playTone(ctx, this.ambience, { freq: 4300 + Math.random() * 300, type: 'sine', start: at + i * 0.045, duration: 0.03, attack: 0.005, release: 0.02, gain: 0.025 * p.crickets });
      }
    }
  }

  // ---- one-shots -----------------------------------------------------------

  /** Rising pentatonic bell arpeggio for milestones, recipes and skills. */
  private stinger(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.02;
    const degrees = [0, 2, 4, 7];
    degrees.forEach((d, i) => {
      const f = scaleFreq(81, MAJOR_PENTATONIC, d);
      const at = t0 + i * 0.14;
      playTone(ctx, this.music, { freq: f, type: 'sine', start: at, duration: 1.6, attack: 0.01, release: 1.3, gain: 0.2 });
      playTone(ctx, this.music, { freq: f * 3, type: 'sine', start: at, duration: 0.5, attack: 0.005, release: 0.4, gain: 0.04 });
    });
    playNoise(ctx, this.music, this.noise, { start: t0, duration: 1.2, attack: 0.3, release: 0.8, gain: 0.03, filter: 'highpass', freq: 5000 });
  }

  private play(sound: SoundName, gain: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const out = this.effects;
    const t = ctx.currentTime + 0.01;
    const noise = this.noise;
    const g = gain;
    switch (sound) {
      case 'gather':
        playNoise(ctx, out, noise, { start: t, duration: 0.09, attack: 0.003, gain: 0.5 * g, filter: 'bandpass', freq: 900 + Math.random() * 300, q: 1.2 });
        playTone(ctx, out, { freq: 320 + Math.random() * 60, freqEnd: 180, type: 'triangle', start: t, duration: 0.08, gain: 0.25 * g });
        break;
      case 'gather_deplete':
        playNoise(ctx, out, noise, { start: t, duration: 0.25, attack: 0.003, gain: 0.5 * g, filter: 'lowpass', freq: 1400, freqEnd: 300 });
        playTone(ctx, out, { freq: 240, freqEnd: 90, type: 'triangle', start: t, duration: 0.3, gain: 0.3 * g });
        break;
      case 'craft':
        [0, 4, 7].forEach((d, i) => playTone(ctx, out, { freq: scaleFreq(69, MAJOR_PENTATONIC, d), type: 'triangle', start: t + i * 0.07, duration: 0.35, attack: 0.005, release: 0.25, gain: 0.22 * g, lowpass: 2400 }));
        playNoise(ctx, out, noise, { start: t, duration: 0.12, gain: 0.25 * g, filter: 'highpass', freq: 2500 });
        break;
      case 'invalid':
        playTone(ctx, out, { freq: 220, freqEnd: 170, type: 'triangle', start: t, duration: 0.12, gain: 0.28 * g, lowpass: 1200 });
        playTone(ctx, out, { freq: 220, freqEnd: 170, type: 'triangle', start: t + 0.14, duration: 0.14, gain: 0.28 * g, lowpass: 1200 });
        break;
      case 'damage':
        playNoise(ctx, out, noise, { start: t, duration: 0.18, attack: 0.002, gain: 0.7 * g, filter: 'lowpass', freq: 1600, freqEnd: 200 });
        playTone(ctx, out, { freq: 140, freqEnd: 50, type: 'sine', start: t, duration: 0.22, gain: 0.5 * g });
        break;
      case 'starving':
        playTone(ctx, out, { freq: 110, freqEnd: 95, type: 'sine', start: t, duration: 0.6, attack: 0.1, release: 0.4, gain: 0.35 * g });
        playTone(ctx, out, { freq: 165, type: 'sine', start: t + 0.5, duration: 0.5, attack: 0.1, release: 0.35, gain: 0.2 * g });
        break;
      case 'telegraph':
        playTone(ctx, out, { freq: 180, freqEnd: 420, type: 'triangle', start: t, duration: 0.45, attack: 0.05, release: 0.15, gain: 0.3 * g, lowpass: 1500 });
        playNoise(ctx, out, noise, { start: t, duration: 0.45, attack: 0.2, release: 0.2, gain: 0.25 * g, filter: 'bandpass', freq: 600, freqEnd: 1800, q: 2 });
        break;
      case 'swing':
        playNoise(ctx, out, noise, { start: t, duration: 0.16, attack: 0.01, gain: 0.4 * g, filter: 'bandpass', freq: 500, freqEnd: 2200, q: 1.5 });
        break;
      case 'hit':
        playNoise(ctx, out, noise, { start: t, duration: 0.14, attack: 0.002, gain: 0.7 * g, filter: 'lowpass', freq: 2200, freqEnd: 300 });
        playTone(ctx, out, { freq: 220, freqEnd: 70, type: 'triangle', start: t, duration: 0.14, gain: 0.45 * g, lowpass: 1200 });
        break;
      case 'enemy_attack':
        playNoise(ctx, out, noise, { start: t, duration: 0.25, attack: 0.01, gain: 0.5 * g, filter: 'lowpass', freq: 3000, freqEnd: 400 });
        playTone(ctx, out, { freq: 90, freqEnd: 45, type: 'sine', start: t, duration: 0.3, gain: 0.4 * g });
        break;
      case 'enemy_died':
        playTone(ctx, out, { freq: 260, freqEnd: 60, type: 'triangle', start: t, duration: 0.5, attack: 0.01, release: 0.35, gain: 0.35 * g, lowpass: 900 });
        playNoise(ctx, out, noise, { start: t, duration: 0.4, attack: 0.02, gain: 0.4 * g, filter: 'lowpass', freq: 800, freqEnd: 120 });
        break;
      case 'death':
        [0, -3, -7, -12].forEach((semi, i) => playTone(ctx, out, { freq: midiToFreq(64 + semi), type: 'triangle', start: t + i * 0.32, duration: 1, attack: 0.03, release: 0.7, gain: 0.25 * g, lowpass: 1200 }));
        break;
      case 'respawn':
        [0, 4, 7, 12].forEach((semi, i) => playTone(ctx, out, { freq: midiToFreq(64 + semi), type: 'sine', start: t + i * 0.12, duration: 0.9, attack: 0.02, release: 0.7, gain: 0.2 * g }));
        break;
      case 'dodge':
        playNoise(ctx, out, noise, { start: t, duration: 0.2, attack: 0.02, gain: 0.3 * g, filter: 'bandpass', freq: 1800, freqEnd: 500, q: 1 });
        break;
      case 'ability':
        playTone(ctx, out, { freq: 330, freqEnd: 660, type: 'sine', start: t, duration: 0.4, attack: 0.02, release: 0.3, gain: 0.25 * g });
        playNoise(ctx, out, noise, { start: t, duration: 0.5, attack: 0.1, release: 0.3, gain: 0.2 * g, filter: 'highpass', freq: 3000 });
        break;
      case 'eat':
        playNoise(ctx, out, noise, { start: t, duration: 0.1, gain: 0.3 * g, filter: 'bandpass', freq: 700, q: 1.5 });
        playNoise(ctx, out, noise, { start: t + 0.13, duration: 0.1, gain: 0.25 * g, filter: 'bandpass', freq: 600, q: 1.5 });
        break;
      case 'tool_break':
        playNoise(ctx, out, noise, { start: t, duration: 0.3, attack: 0.002, gain: 0.6 * g, filter: 'highpass', freq: 1800 });
        playTone(ctx, out, { freq: 400, freqEnd: 120, type: 'triangle', start: t, duration: 0.3, gain: 0.3 * g, lowpass: 1500 });
        break;
      case 'place':
        playNoise(ctx, out, noise, { start: t, duration: 0.15, attack: 0.002, gain: 0.5 * g, filter: 'lowpass', freq: 900, freqEnd: 200 });
        playTone(ctx, out, { freq: 160, freqEnd: 90, type: 'triangle', start: t, duration: 0.2, gain: 0.3 * g, lowpass: 800 });
        break;
      case 'cache':
        [0, 2, 4].forEach((d, i) => playTone(ctx, out, { freq: scaleFreq(69, MAJOR_PENTATONIC, d), type: 'sine', start: t + i * 0.1, duration: 0.5, attack: 0.01, release: 0.4, gain: 0.2 * g }));
        break;
      case 'travel':
        playNoise(ctx, out, noise, { start: t, duration: 2.5, attack: 0.8, release: 1.4, gain: 0.35 * g, filter: 'lowpass', freq: 500, freqEnd: 250 });
        playTone(ctx, out, { freq: 196, type: 'sine', start: t + 0.3, duration: 1.6, attack: 0.3, release: 1, gain: 0.15 * g });
        break;
      case 'dusk_bell':
        playTone(ctx, out, { freq: midiToFreq(64), type: 'sine', start: t, duration: 2.2, attack: 0.01, release: 2, gain: 0.25 * g });
        playTone(ctx, out, { freq: midiToFreq(64) * 2.76, type: 'sine', start: t, duration: 0.9, attack: 0.005, release: 0.8, gain: 0.06 * g });
        playTone(ctx, out, { freq: midiToFreq(59), type: 'sine', start: t + 1.1, duration: 2.4, attack: 0.01, release: 2.2, gain: 0.22 * g });
        break;
      case 'dawn_bell':
        playTone(ctx, out, { freq: midiToFreq(69), type: 'sine', start: t, duration: 2, attack: 0.01, release: 1.8, gain: 0.2 * g });
        playTone(ctx, out, { freq: midiToFreq(76), type: 'sine', start: t + 0.5, duration: 2, attack: 0.01, release: 1.8, gain: 0.16 * g });
        break;
      case 'ui_open':
        playTone(ctx, out, { freq: 520, freqEnd: 780, type: 'sine', start: t, duration: 0.09, gain: 0.18 * g });
        break;
      case 'ui_close':
        playTone(ctx, out, { freq: 700, freqEnd: 460, type: 'sine', start: t, duration: 0.09, gain: 0.16 * g });
        break;
      case 'ui_select':
        playTone(ctx, out, { freq: 880, type: 'sine', start: t, duration: 0.05, gain: 0.12 * g });
        break;
    }
  }
}
