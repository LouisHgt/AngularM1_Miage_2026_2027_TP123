import { METER_FLOOR_DB } from '../models/audio-levels.model';
import {
  LEVEL_FALL_DB_PER_S,
  PEAK_FALL_DB_PER_S,
  PEAK_HOLD_MS,
  amplitudeToDb,
  dbToRatio,
  holdPeak,
  isClipping,
  measureChannel,
  smoothLevel,
} from './audio-levels';

describe('audio-levels', () => {
  it('convertit une amplitude en dBFS, bornée par le plancher', () => {
    expect(amplitudeToDb(1)).toBe(0);
    expect(amplitudeToDb(0.5)).toBeCloseTo(-6.02, 2);
    expect(amplitudeToDb(0)).toBe(METER_FLOOR_DB);
    expect(amplitudeToDb(1e-9)).toBe(METER_FLOOR_DB);
    expect(amplitudeToDb(Number.NaN)).toBe(METER_FLOOR_DB);
  });

  it('mesure RMS et crête : silence au plancher', () => {
    expect(measureChannel(new Float32Array(128))).toEqual({ rms: METER_FLOOR_DB, peak: METER_FLOOR_DB });
    expect(measureChannel(new Float32Array(0))).toEqual({ rms: METER_FLOOR_DB, peak: METER_FLOOR_DB });
  });

  it('mesure RMS et crête : une sinusoïde pleine échelle donne 0 dB de crête et −3 dB de RMS', () => {
    const sine = Float32Array.from({ length: 4800 }, (_, i) => Math.sin((2 * Math.PI * i) / 48));
    const level = measureChannel(sine);
    expect(level.peak).toBeCloseTo(0, 2);
    expect(level.rms).toBeCloseTo(-3.01, 1);
  });

  it('la crête retient le signe le plus fort, positif ou négatif', () => {
    expect(measureChannel(Float32Array.from([0.1, -0.5, 0.25])).peak).toBeCloseTo(-6.02, 2);
  });

  it('place un niveau sur la longueur du vu-mètre', () => {
    expect(dbToRatio(0)).toBe(1);
    expect(dbToRatio(METER_FLOOR_DB)).toBe(0);
    expect(dbToRatio(METER_FLOOR_DB / 2)).toBe(0.5);
    expect(dbToRatio(6)).toBe(1);
    expect(dbToRatio(-120)).toBe(0);
    expect(dbToRatio(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(dbToRatio(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it('signale la saturation à partir de 0 dBFS seulement', () => {
    expect(isClipping(0)).toBe(true);
    expect(isClipping(2.5)).toBe(true);
    expect(isClipping(-0.1)).toBe(false);
  });

  describe('inertie de la barre', () => {
    it('monte tout de suite', () => {
      expect(smoothLevel(-40, -10, 16)).toBe(-10);
    });

    it('redescend à vitesse fixe', () => {
      expect(smoothLevel(-10, -50, 100)).toBeCloseTo(-10 - LEVEL_FALL_DB_PER_S * 0.1, 5);
    });

    it('ne passe jamais sous le niveau actuel ni sous le plancher', () => {
      expect(smoothLevel(-10, -12, 1000)).toBe(-12);
      expect(smoothLevel(-55, -90, 10_000)).toBe(METER_FLOOR_DB);
    });
  });

  describe('trait de crête', () => {
    it('monte tout de suite au nouveau crête', () => {
      expect(holdPeak({ db: -20, at: 0 }, -6, 500)).toEqual({ db: -6, at: 500 });
    });

    it('reste en place pendant la pause', () => {
      const hold = { db: -6, at: 1000 };
      expect(holdPeak(hold, -30, 1000 + PEAK_HOLD_MS)).toBe(hold);
    });

    it('redescend après la pause', () => {
      const next = holdPeak({ db: -6, at: 0 }, -40, PEAK_HOLD_MS + 500);
      expect(next.db).toBeCloseTo(-6 - PEAK_FALL_DB_PER_S * 0.5, 5);
      expect(next.at).toBe(0);
    });

    it('se recale sur le crête actuel une fois redescendu', () => {
      expect(holdPeak({ db: -6, at: 0 }, -10, PEAK_HOLD_MS + 5000)).toEqual({ db: -10, at: PEAK_HOLD_MS + 5000 });
    });
  });
});
