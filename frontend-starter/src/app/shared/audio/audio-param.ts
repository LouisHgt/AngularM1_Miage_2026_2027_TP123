/** Constante de temps des changements : assez courte pour être immédiate, sans clic audible. */
export const PARAM_SMOOTHING = 0.015;

/** Change un paramètre audio en douceur : un saut brutal (gain, fréquence) s'entend comme un clic. */
export function setAudioParam(param: AudioParam, value: number, context: BaseAudioContext): void {
  if (param.value === value) {
    return;
  }
  if (typeof param.setTargetAtTime === 'function') {
    param.setTargetAtTime(value, context.currentTime, PARAM_SMOOTHING);
  } else {
    param.value = value;
  }
}

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}
