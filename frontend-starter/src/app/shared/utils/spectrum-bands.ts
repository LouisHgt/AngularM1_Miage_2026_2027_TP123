/** Bornes du spectre affiché : en dessous de 30 Hz et au-dessus de 16 kHz, il n'y a presque rien d'utile. */
export const SPECTRUM_MIN_HZ = 30;
export const SPECTRUM_MAX_HZ = 16000;

/**
 * Regroupe les bins d'une FFT (`AnalyserNode.getByteFrequencyData`, 0 à 255) en
 * `bandCount` bandes réparties sur une échelle logarithmique, comme l'oreille :
 * autant de place pour 100 → 200 Hz que pour 5 → 10 kHz. Chaque bande garde le
 * bin le plus fort, ramené entre 0 et 1.
 *
 * Dans les graves, une bande peut être plus étroite qu'un bin : elle reprend
 * alors le bin qui contient sa fréquence, pour ne pas laisser de trou.
 */
export function logBands(
  bins: ArrayLike<number>,
  sampleRate: number,
  bandCount: number,
  minHz = SPECTRUM_MIN_HZ,
  maxHz = SPECTRUM_MAX_HZ,
): number[] {
  if (bandCount <= 0 || bins.length === 0 || sampleRate <= 0) {
    return Array.from({ length: Math.max(0, bandCount) }, () => 0);
  }
  // Le bin i couvre la fréquence i × (sampleRate / fftSize), avec fftSize = 2 × bins.length.
  const hzPerBin = sampleRate / (2 * bins.length);
  const top = Math.min(maxHz, sampleRate / 2);
  const ratio = top / minHz;
  const lastBin = bins.length - 1;

  return Array.from({ length: bandCount }, (_, band) => {
    const low = minHz * ratio ** (band / bandCount);
    const high = minHz * ratio ** ((band + 1) / bandCount);
    const first = Math.min(lastBin, Math.floor(low / hzPerBin));
    const last = Math.min(lastBin, Math.max(first, Math.ceil(high / hzPerBin) - 1));
    let strongest = 0;
    for (let bin = first; bin <= last; bin++) {
      strongest = Math.max(strongest, bins[bin]);
    }
    return strongest / 255;
  });
}

/** Position horizontale (0 à 1) d'une fréquence sur l'échelle logarithmique du spectre. */
export function frequencyToRatio(hz: number, minHz = SPECTRUM_MIN_HZ, maxHz = SPECTRUM_MAX_HZ): number {
  if (hz <= minHz) {
    return 0;
  }
  return Math.min(1, Math.log(hz / minHz) / Math.log(maxHz / minHz));
}
