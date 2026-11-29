import { EqBand } from './effects/eq-effect';

/**
 * Réponse en fréquence de l'EQ, calculée sans Web Audio pour dessiner la courbe
 * et la tester. Formules de l'« Audio EQ Cookbook » (R. Bristow-Johnson), celles
 * qu'utilise le `BiquadFilterNode` de la Web Audio API.
 */

interface Coefficients {
  b0: number;
  b1: number;
  b2: number;
  a0: number;
  a1: number;
  a2: number;
}

function coefficients(band: EqBand, gainDb: number, sampleRate: number): Coefficients {
  const a = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * band.frequency) / sampleRate;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  if (band.type === 'peaking') {
    const alpha = sin / (2 * band.q);
    return { b0: 1 + alpha * a, b1: -2 * cos, b2: 1 - alpha * a, a0: 1 + alpha / a, a1: -2 * cos, a2: 1 - alpha / a };
  }
  // Plateaux : la Web Audio API utilise une pente S = 1, d'où alpha = sin / 2 · √2.
  const alpha = (sin / 2) * Math.SQRT2;
  const twoSqrtAAlpha = 2 * Math.sqrt(a) * alpha;
  if (band.type === 'lowshelf') {
    return {
      b0: a * (a + 1 - (a - 1) * cos + twoSqrtAAlpha),
      b1: 2 * a * (a - 1 - (a + 1) * cos),
      b2: a * (a + 1 - (a - 1) * cos - twoSqrtAAlpha),
      a0: a + 1 + (a - 1) * cos + twoSqrtAAlpha,
      a1: -2 * (a - 1 + (a + 1) * cos),
      a2: a + 1 + (a - 1) * cos - twoSqrtAAlpha,
    };
  }
  return {
    b0: a * (a + 1 + (a - 1) * cos + twoSqrtAAlpha),
    b1: -2 * a * (a - 1 + (a + 1) * cos),
    b2: a * (a + 1 + (a - 1) * cos - twoSqrtAAlpha),
    a0: a + 1 - (a - 1) * cos + twoSqrtAAlpha,
    a1: 2 * (a - 1 - (a + 1) * cos),
    a2: a + 1 - (a - 1) * cos - twoSqrtAAlpha,
  };
}

/** Gain en dB d'un filtre à la fréquence `frequency` : |H(e^jω)|. */
function magnitudeDb(c: Coefficients, frequency: number, sampleRate: number): number {
  const w = (2 * Math.PI * frequency) / sampleRate;
  const numRe = c.b0 + c.b1 * Math.cos(w) + c.b2 * Math.cos(2 * w);
  const numIm = -(c.b1 * Math.sin(w) + c.b2 * Math.sin(2 * w));
  const denRe = c.a0 + c.a1 * Math.cos(w) + c.a2 * Math.cos(2 * w);
  const denIm = -(c.a1 * Math.sin(w) + c.a2 * Math.sin(2 * w));
  return 10 * Math.log10((numRe ** 2 + numIm ** 2) / (denRe ** 2 + denIm ** 2));
}

/** Gain total de l'EQ (somme des bandes en série, en dB) pour chaque fréquence demandée. */
export function eqResponse(
  bands: readonly EqBand[],
  gains: Record<string, number>,
  frequencies: readonly number[],
  sampleRate = 44100,
): number[] {
  const filters = bands.map((band) => coefficients(band, gains[band.key] ?? 0, sampleRate));
  return frequencies.map((frequency) =>
    filters.reduce((total, filter) => total + magnitudeDb(filter, frequency, sampleRate), 0),
  );
}

/** `count` fréquences réparties régulièrement sur une échelle logarithmique. */
export function logFrequencies(count: number, min = 20, max = 20000): number[] {
  return Array.from({ length: count }, (_, index) => min * Math.pow(max / min, index / (count - 1)));
}
