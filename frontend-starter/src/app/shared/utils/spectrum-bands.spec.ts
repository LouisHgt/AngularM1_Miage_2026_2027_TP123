import { SPECTRUM_MAX_HZ, SPECTRUM_MIN_HZ, frequencyToRatio, logBands } from './spectrum-bands';

const SAMPLE_RATE = 44100;
/** 2048 bins, comme `AnalyserNode.frequencyBinCount` pour une FFT de 4096. */
const BIN_COUNT = 2048;
const HZ_PER_BIN = SAMPLE_RATE / (2 * BIN_COUNT);

/** Bins tous nuls sauf celui qui contient `hz`. */
function toneAt(hz: number, value = 255): Uint8Array {
  const bins = new Uint8Array(BIN_COUNT);
  bins[Math.floor(hz / HZ_PER_BIN)] = value;
  return bins;
}

/** Indice de la bande attendue pour `hz`, d'après l'échelle logarithmique. */
function expectedBand(hz: number, bandCount: number): number {
  return Math.floor((Math.log(hz / SPECTRUM_MIN_HZ) / Math.log(SPECTRUM_MAX_HZ / SPECTRUM_MIN_HZ)) * bandCount);
}

describe('logBands', () => {
  it('renvoie une valeur de 0 à 1 par bande', () => {
    const bands = logBands(new Uint8Array(BIN_COUNT).fill(128), SAMPLE_RATE, 40);
    expect(bands).toHaveLength(40);
    for (const value of bands) {
      expect(value).toBeCloseTo(128 / 255, 5);
    }
  });

  it('place un son de 1 kHz dans la bande qui contient 1 kHz, et nulle part ailleurs', () => {
    const bands = logBands(toneAt(1000), SAMPLE_RATE, 40);
    const lit = bands.flatMap((value, index) => (value > 0 ? [index] : []));
    expect(lit).toEqual([expectedBand(1000, 40)]);
    expect(bands[lit[0]]).toBe(1);
  });

  it('les graves sont étalés : 100 Hz est à gauche, 10 kHz à droite', () => {
    const low = logBands(toneAt(100), SAMPLE_RATE, 40).findIndex((value) => value > 0);
    const high = logBands(toneAt(10000), SAMPLE_RATE, 40).findIndex((value) => value > 0);
    expect(low).toBeLessThan(10);
    expect(high).toBeGreaterThan(30);
  });

  it('aucune bande grave ne reste vide quand elle est plus étroite qu’un bin', () => {
    const bands = logBands(new Uint8Array(BIN_COUNT).fill(200), SAMPLE_RATE, 120);
    expect(bands.every((value) => value > 0)).toBe(true);
  });

  it('ne dépasse pas la fréquence de Nyquist pour un échantillonnage bas', () => {
    const bins = new Uint8Array(BIN_COUNT).fill(50);
    const bands = logBands(bins, 16000, 20);
    expect(bands).toHaveLength(20);
    expect(bands.every((value) => value > 0)).toBe(true);
  });

  it('cas limites : aucune bande, aucun bin, fréquence nulle', () => {
    expect(logBands(new Uint8Array(BIN_COUNT), SAMPLE_RATE, 0)).toEqual([]);
    expect(logBands(new Uint8Array(0), SAMPLE_RATE, 3)).toEqual([0, 0, 0]);
    expect(logBands(new Uint8Array(BIN_COUNT), 0, 2)).toEqual([0, 0]);
  });
});

describe('frequencyToRatio', () => {
  it('place les fréquences sur la même échelle que les bandes', () => {
    expect(frequencyToRatio(SPECTRUM_MIN_HZ)).toBe(0);
    expect(frequencyToRatio(10)).toBe(0);
    expect(frequencyToRatio(SPECTRUM_MAX_HZ)).toBe(1);
    expect(frequencyToRatio(40000)).toBe(1);
    const middle = Math.sqrt(SPECTRUM_MIN_HZ * SPECTRUM_MAX_HZ);
    expect(frequencyToRatio(middle)).toBeCloseTo(0.5, 5);
  });
});
