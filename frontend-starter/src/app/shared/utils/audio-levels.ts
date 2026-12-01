import { ChannelLevel, METER_FLOOR_DB } from '../models/audio-levels.model';

/**
 * À partir de ce crête (dBFS), on allume le témoin de saturation : 0 dBFS est la
 * pleine échelle, au-delà les haut-parleurs écrêtent. Un seuil plus bas (−0,1)
 * s'allumerait en permanence sur les morceaux du commerce, masterisés très près de 0.
 */
export const CLIP_DB = 0;
/** Durée pendant laquelle le trait de crête reste en place avant de redescendre. */
export const PEAK_HOLD_MS = 1000;
/** Vitesse de chute du trait de crête après la pause, en dB par seconde. */
export const PEAK_FALL_DB_PER_S = 20;

/** Amplitude linéaire (1 = pleine échelle) → dBFS, bornée par le plancher du vu-mètre. */
export function amplitudeToDb(amplitude: number, floor = METER_FLOOR_DB): number {
  if (!(amplitude > 0)) {
    return floor;
  }
  return Math.max(floor, 20 * Math.log10(amplitude));
}

/** Mesure RMS et crête d'une fenêtre d'échantillons (`AnalyserNode.getFloatTimeDomainData`). */
export function measureChannel(samples: Float32Array, floor = METER_FLOOR_DB): ChannelLevel {
  let sumOfSquares = 0;
  let peak = 0;
  for (const sample of samples) {
    sumOfSquares += sample * sample;
    const magnitude = Math.abs(sample);
    if (magnitude > peak) {
      peak = magnitude;
    }
  }
  const rms = samples.length > 0 ? Math.sqrt(sumOfSquares / samples.length) : 0;
  return { rms: amplitudeToDb(rms, floor), peak: amplitudeToDb(peak, floor) };
}

/** dBFS → part de la longueur du vu-mètre (0 au plancher, 1 à 0 dB). */
export function dbToRatio(db: number, floor = METER_FLOOR_DB): number {
  if (!Number.isFinite(db)) {
    return db > 0 ? 1 : 0;
  }
  return Math.min(1, Math.max(0, (db - floor) / -floor));
}

export function isClipping(peakDb: number): boolean {
  return peakDb >= CLIP_DB;
}

/** Vitesse de retombée de la barre RMS affichée, en dB par seconde. */
export const LEVEL_FALL_DB_PER_S = 30;

/**
 * Inertie de la barre des vu-mètres : elle monte tout de suite, mais redescend à
 * `LEVEL_FALL_DB_PER_S` au lieu de suivre chaque fenêtre, sinon elle tremblote.
 */
export function smoothLevel(shownDb: number, currentDb: number, elapsedMs: number, floor = METER_FLOOR_DB): number {
  if (currentDb >= shownDb) {
    return currentDb;
  }
  const fallen = shownDb - (Math.max(0, elapsedMs) / 1000) * LEVEL_FALL_DB_PER_S;
  return Math.max(currentDb, floor, fallen);
}

/** Trait de crête d'un canal : niveau retenu et instant où il a été atteint. */
export interface PeakHold {
  db: number;
  at: number;
}

/**
 * Trait de crête des vu-mètres : il monte tout de suite, reste en place
 * `PEAK_HOLD_MS`, puis redescend à `PEAK_FALL_DB_PER_S` sans passer sous le crête actuel.
 */
export function holdPeak(hold: PeakHold, peakDb: number, now: number, floor = METER_FLOOR_DB): PeakHold {
  if (peakDb >= hold.db) {
    return { db: peakDb, at: now };
  }
  const elapsed = now - hold.at;
  if (elapsed <= PEAK_HOLD_MS) {
    return hold;
  }
  const fallen = hold.db - ((elapsed - PEAK_HOLD_MS) / 1000) * PEAK_FALL_DB_PER_S;
  return fallen > peakDb ? { db: Math.max(floor, fallen), at: hold.at } : { db: peakDb, at: now };
}
