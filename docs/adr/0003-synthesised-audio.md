# ADR 0003: Synthesised audio

## Status

Accepted, 2026-11-26.

## Context

The design document (02 §14) requires ambient island loops that vary by biome
and time of day, clear UI feedback sounds, combat wind-up and hit confirmation,
adaptive music (exploration, dusk warning, night danger, discovery stinger) and
master/music/ambience/effects controls. The repository contains no audio
assets, no budget exists for licensed music, and no copyrighted audio may be
shipped. Audio must also be safe for server-side rendering, tests and browsers
without Web Audio.

## Decision

All sound is synthesised at runtime with the Web Audio API; nothing is loaded
from disk or the network.

- `apps/web/src/game/audio/synth.ts` holds the building blocks: gain
  envelopes, a white-noise buffer, one-shot tones and filtered noise bursts,
  looping noise layers with a slow LFO, detuned triangle pads and pentatonic
  scale helpers. Only sine/triangle oscillators and filtered noise are used;
  no square or raw sawtooth waves.
- `apps/web/src/game/audio/mixer.ts` is pure policy, unit-tested in node:
  channel gain (`master * channel`), the music state machine
  (`nextMusicState(phase, inDanger)`), the event-to-cue mapping, per-sound
  cooldowns so spammed events do not stack, and the per-island ambience
  profile.
- `apps/web/src/game/audio/AudioDirector.ts` owns the AudioContext and the
  graph (`master -> music | ambience | effects`), subscribes to
  `GameRuntime.onEvent`, `settings` and `hud`, crossfades the pads between
  states and schedules motifs and ambient detail with a short lookahead timer.
- `apps/web/src/components/AudioBridge.tsx` creates the director once and
  starts it on the first pointer/key gesture, as browsers require.

If `AudioContext` is unavailable every call is a no-op. Master volume zero
suspends the context so an idle tab does not burn CPU.

## Swapping in real assets later

The policy and the rendering are separate on purpose. To move to recorded
assets:

1. Keep `mixer.ts` as is; the cue names (`SoundName`) and music states become
   the asset keys.
2. Replace the `play(sound)` switch in `AudioDirector` with buffer playback:
   decode files once (`ctx.decodeAudioData`) into a `Map<SoundName,
   AudioBuffer>` and play them through the same `effects` gain node.
3. Replace `createPad`/motif scheduling with looped stems per `MusicState`
   connected to the existing per-state gain nodes; the crossfade code does not
   change.
4. Replace the noise loops with recorded ambience loops keyed by
   `ambienceProfile` weights.

Everything else (gesture start, settings, suspend, throttling, remote-player
attenuation) stays the same.

## Consequences

Positive: zero asset bytes, no licensing risk, instant load, deterministic
behaviour in tests. Negative: the sound is simple and the mix cannot be judged
without listening in a browser; tuning values live in code rather than in an
audio tool.
