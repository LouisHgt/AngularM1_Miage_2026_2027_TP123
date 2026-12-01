import { dbToGain, setAudioParam } from '../audio-param';
import { BaseEffect } from './base-effect';

/** Nombre de points de la courbe de saturation : assez pour une courbe lisse. */
export const DISTORTION_CURVE_POINTS = 2048;

/**
 * Courbe de saturation douce : `y = tanh(k·x) / tanh(k)`. Les petits signaux sont
 * amplifiés presque linéairement, les grands sont arrondis vers ±1, comme un
 * ampli à lampes poussé. `drive` (0 → 1) règle `k` de 1 (presque propre) à 50.
 */
export function distortionCurve(drive: number, points = DISTORTION_CURVE_POINTS): Float32Array<ArrayBuffer> {
  const k = 1 + Math.min(1, Math.max(0, drive)) * 49;
  const normalisation = Math.tanh(k);
  const curve = new Float32Array(points);
  for (let index = 0; index < points; index++) {
    const x = (index / (points - 1)) * 2 - 1;
    curve[index] = Math.tanh(k * x) / normalisation;
  }
  return curve;
}

/**
 * Distorsion (mission B4) : `WaveShaperNode` (courbe de saturation, suréchantillonné
 * 4× pour limiter le repliement des aigus), puis un passe-bas « tonalité » qui
 * adoucit les harmoniques criardes, puis un gain de sortie pour compenser le
 * volume, qui monte avec la saturation.
 */
export class DistortionEffect extends BaseEffect {
  private readonly shaper: WaveShaperNode;
  private readonly tone: BiquadFilterNode;
  private readonly level: GainNode;
  private drive = -1;

  constructor(context: BaseAudioContext, id: string) {
    super(context, id, 'distortion');
    this.shaper = this.track(context.createWaveShaper());
    this.shaper.oversample = '4x';
    this.tone = this.track(context.createBiquadFilter());
    this.tone.type = 'lowpass';
    this.level = this.track(context.createGain());
    this.inner.connect(this.shaper);
    this.shaper.connect(this.tone);
    this.tone.connect(this.level);
    this.level.connect(this.output);
  }

  protected applyParams(params: Record<string, number>): void {
    // Recalculer la courbe coûte 2048 tanh : seulement quand la saturation change.
    if (params['drive'] !== this.drive) {
      this.drive = params['drive'];
      this.shaper.curve = distortionCurve(this.drive);
    }
    setAudioParam(this.tone.frequency, params['tone'], this.context);
    setAudioParam(this.level.gain, dbToGain(params['level']), this.context);
  }
}
