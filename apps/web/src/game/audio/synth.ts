/**
 * Small Web Audio builders: envelopes, noise, tones and looping layers.
 * Everything is synthesised; no audio assets (ADR 0003). Only soft
 * waveforms (sine/triangle, filtered noise) are used.
 */

export interface ToneOptions {
  freq: number;
  /** Optional glide target reached at the end of the note. */
  freqEnd?: number;
  type?: OscillatorType;
  start: number;
  duration: number;
  attack?: number;
  release?: number;
  gain: number;
  /** Lowpass cutoff in Hz; omitted means no filter. */
  lowpass?: number;
  detune?: number;
}

export interface NoiseOptions {
  start: number;
  duration: number;
  attack?: number;
  release?: number;
  gain: number;
  filter?: BiquadFilterType;
  freq?: number;
  /** Optional filter sweep target reached at the end. */
  freqEnd?: number;
  q?: number;
}

/** Attack, sustain, release on a gain param, starting from silence. */
export function envelope(param: AudioParam, start: number, attack: number, hold: number, release: number, peak: number): void {
  const a = Math.max(0.003, attack);
  param.cancelScheduledValues(start);
  param.setValueAtTime(0.0001, start);
  param.linearRampToValueAtTime(Math.max(0.0001, peak), start + a);
  param.setValueAtTime(Math.max(0.0001, peak), start + a + Math.max(0, hold));
  param.exponentialRampToValueAtTime(0.0001, start + a + Math.max(0, hold) + Math.max(0.01, release));
}

export function createNoiseBuffer(ctx: BaseAudioContext, seconds = 2): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

export function playTone(ctx: BaseAudioContext, dest: AudioNode, o: ToneOptions): void {
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, o.start);
  if (o.detune) osc.detune.setValueAtTime(o.detune, o.start);
  if (o.freqEnd !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.freqEnd), o.start + o.duration);
  const gain = ctx.createGain();
  const release = o.release ?? Math.min(0.2, o.duration * 0.5);
  const attack = o.attack ?? 0.005;
  envelope(gain.gain, o.start, attack, Math.max(0, o.duration - attack - release), release, o.gain);
  let head: AudioNode = osc;
  if (o.lowpass !== undefined) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = o.lowpass;
    head.connect(filter);
    head = filter;
  }
  head.connect(gain).connect(dest);
  osc.start(o.start);
  osc.stop(o.start + o.duration + 0.05);
  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
  };
}

export function playNoise(ctx: BaseAudioContext, dest: AudioNode, buffer: AudioBuffer, o: NoiseOptions): void {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = o.filter ?? 'lowpass';
  filter.frequency.setValueAtTime(o.freq ?? 1200, o.start);
  if (o.freqEnd !== undefined) filter.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), o.start + o.duration);
  filter.Q.value = o.q ?? 0.7;
  const gain = ctx.createGain();
  const release = o.release ?? Math.min(0.15, o.duration * 0.5);
  const attack = o.attack ?? 0.005;
  envelope(gain.gain, o.start, attack, Math.max(0, o.duration - attack - release), release, o.gain);
  src.connect(filter).connect(gain).connect(dest);
  src.start(o.start);
  src.stop(o.start + o.duration + 0.05);
  src.onended = () => {
    src.disconnect();
    gain.disconnect();
  };
}

export interface Layer {
  /** Level control for the layer; ramp it to crossfade. */
  level: AudioParam;
  stop(): void;
}

/** Looping filtered noise with a slow LFO on the cutoff (wind, surf). */
export function createNoiseLayer(ctx: BaseAudioContext, dest: AudioNode, buffer: AudioBuffer, o: { filter: BiquadFilterType; freq: number; q?: number; lfoHz?: number; lfoDepth?: number }): Layer {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = o.filter;
  filter.frequency.value = o.freq;
  filter.Q.value = o.q ?? 0.7;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  src.connect(filter).connect(gain).connect(dest);
  const lfo = ctx.createOscillator();
  const lfoGain = ctx.createGain();
  lfo.frequency.value = o.lfoHz ?? 0.1;
  lfoGain.gain.value = o.lfoDepth ?? o.freq * 0.4;
  lfo.connect(lfoGain).connect(filter.frequency);
  src.start();
  lfo.start();
  return {
    level: gain.gain,
    stop: () => {
      src.stop();
      lfo.stop();
      src.disconnect();
      lfo.disconnect();
      gain.disconnect();
    },
  };
}

/** Sustained pad: detuned soft oscillators through a lowpass. Used for drones. */
export function createPad(ctx: BaseAudioContext, dest: AudioNode, freqs: readonly number[], o: { type?: OscillatorType; lowpass: number; detuneCents?: number }): Layer {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = o.lowpass;
  filter.connect(gain).connect(dest);
  const oscs: OscillatorNode[] = [];
  const detune = o.detuneCents ?? 6;
  for (const f of freqs) {
    for (const d of [-detune, detune]) {
      const osc = ctx.createOscillator();
      osc.type = o.type ?? 'triangle';
      osc.frequency.value = f;
      osc.detune.value = d;
      const part = ctx.createGain();
      part.gain.value = 0.5 / Math.max(1, freqs.length);
      osc.connect(part).connect(filter);
      osc.start();
      oscs.push(osc);
    }
  }
  return {
    level: gain.gain,
    stop: () => {
      for (const osc of oscs) {
        osc.stop();
        osc.disconnect();
      }
      gain.disconnect();
    },
  };
}

/** Smooth gain ramp used for crossfades. `seconds` is the time to reach roughly 95%. */
export function rampGain(param: AudioParam, target: number, now: number, seconds: number): void {
  param.cancelScheduledValues(now);
  param.setTargetAtTime(Math.max(0, target), now, Math.max(0.01, seconds / 3));
}

export const midiToFreq = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** Major pentatonic intervals in semitones; minor pentatonic for darker states. */
export const MAJOR_PENTATONIC: readonly number[] = [0, 2, 4, 7, 9];
export const MINOR_PENTATONIC: readonly number[] = [0, 3, 5, 7, 10];

/** Frequency of scale degree `degree` (may exceed the octave) above `rootMidi`. */
export function scaleFreq(rootMidi: number, scale: readonly number[], degree: number): number {
  const n = scale.length;
  const octave = Math.floor(degree / n);
  const step = scale[((degree % n) + n) % n] ?? 0;
  return midiToFreq(rootMidi + octave * 12 + step);
}
