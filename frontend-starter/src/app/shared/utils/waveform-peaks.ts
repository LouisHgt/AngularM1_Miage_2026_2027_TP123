/** Amplitudes minimale et maximale d'une tranche de la forme d'onde, entre -1 et 1. */
export interface WaveformPeak {
  min: number;
  max: number;
}

/** Nombre d'échantillons lus au maximum par tranche : assez pour l'affichage, rapide sur un long morceau. */
const MAX_SAMPLES_PER_BUCKET = 2000;

/**
 * Résume un `AudioBuffer` en `buckets` tranches, en gardant pour chacune le min
 * et le max de tous les canaux. C'est ce qu'on dessine comme forme d'onde.
 */
export function computePeaks(buffer: AudioBuffer, buckets: number): WaveformPeak[] {
  const count = Math.max(1, Math.floor(buckets));
  const length = buffer.length || 0;
  const channels: Float32Array[] = [];
  for (let channel = 0; channel < (buffer.numberOfChannels || 0); channel++) {
    channels.push(buffer.getChannelData(channel));
  }

  const peaks: WaveformPeak[] = [];
  for (let bucket = 0; bucket < count; bucket++) {
    const start = Math.floor((bucket * length) / count);
    const end = Math.max(start + 1, Math.floor(((bucket + 1) * length) / count));
    const stride = Math.max(1, Math.floor((end - start) / MAX_SAMPLES_PER_BUCKET));
    let min = 0;
    let max = 0;
    for (const data of channels) {
      for (let index = start; index < end && index < length; index += stride) {
        const sample = data[index];
        if (sample < min) min = sample;
        if (sample > max) max = sample;
      }
    }
    peaks.push({ min, max });
  }
  return peaks;
}
