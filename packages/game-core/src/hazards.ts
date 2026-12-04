/**
 * Hazard timing that the server and every client derive identically (M13, 05 §9).
 *
 * Heat vents cycle dormant -> telegraph -> burst on a clock with no per-tick state on the wire: the phase is a pure function of
 * the island's `worldSeconds` (carried by every snapshot and delta) and the hazard's entity id, which fixes a per-vent offset so
 * vents on one island do not all fire together.
 *
 *   offset      = (fnv1a32(hazardEntityId) / 2^32) * cycleSeconds
 *   t           = worldSeconds + offset
 *   cycleIndex  = floor(t / cycleSeconds)
 *   within      = t - cycleIndex * cycleSeconds              (0 <= within < cycleSeconds)
 *   dormant     : 0                                   <= within < cycleSeconds - telegraphSeconds - burstSeconds
 *   telegraph   : cycleSeconds - telegraph - burst    <= within < cycleSeconds - burstSeconds
 *   burst       : cycleSeconds - burstSeconds         <= within < cycleSeconds
 *
 * The burst damages every living player inside the vent's disc once, at the moment it begins (`ventBurstStartedBetween`).
 * The counter is timing: step out during the telegraph.
 */

export interface VentTiming {
  cycleSeconds: number;
  telegraphSeconds: number;
  burstSeconds: number;
}

export type VentPhase = 'dormant' | 'telegraph' | 'burst';

export interface VentState {
  phase: VentPhase;
  /** Seconds until this phase ends. */
  remainingSeconds: number;
  /** Seconds into the current phase. */
  elapsedSeconds: number;
  cycleIndex: number;
}

/** FNV-1a 32-bit over UTF-16 code units; the same function must be used on both sides, so it lives here. */
export function hazardHash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function ventOffsetSeconds(hazardEntityId: string, cycleSeconds: number): number {
  return (hazardHash(hazardEntityId) / 4294967296) * cycleSeconds;
}

export function ventPhaseAt(worldSeconds: number, hazardEntityId: string, timing: VentTiming): VentState {
  const { cycleSeconds: cycle, telegraphSeconds, burstSeconds } = timing;
  const t = worldSeconds + ventOffsetSeconds(hazardEntityId, cycle);
  const cycleIndex = Math.floor(t / cycle);
  const within = t - cycleIndex * cycle;
  const telegraphStart = cycle - telegraphSeconds - burstSeconds;
  const burstStart = cycle - burstSeconds;
  if (within < telegraphStart) return { phase: 'dormant', remainingSeconds: telegraphStart - within, elapsedSeconds: within, cycleIndex };
  if (within < burstStart) return { phase: 'telegraph', remainingSeconds: burstStart - within, elapsedSeconds: within - telegraphStart, cycleIndex };
  return { phase: 'burst', remainingSeconds: cycle - within, elapsedSeconds: within - burstStart, cycleIndex };
}

/** True when a burst begins in the half-open interval (prevWorldSeconds, worldSeconds]; the server applies burst damage on that tick. */
export function ventBurstStartedBetween(prevWorldSeconds: number, worldSeconds: number, hazardEntityId: string, timing: VentTiming): boolean {
  const offset = ventOffsetSeconds(hazardEntityId, timing.cycleSeconds);
  const burstStart = timing.cycleSeconds - timing.burstSeconds;
  const before = Math.floor((prevWorldSeconds + offset - burstStart) / timing.cycleSeconds);
  const after = Math.floor((worldSeconds + offset - burstStart) / timing.cycleSeconds);
  return after > before;
}
