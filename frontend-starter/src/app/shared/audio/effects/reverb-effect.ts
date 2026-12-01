import { setAudioParam } from '../audio-param';
import { BaseEffect } from './base-effect';

/**
 * Réponse impulsionnelle synthétique : un bruit qui s'éteint progressivement.
 * Convoluer le son avec ce bruit imite les réflexions d'une pièce.
 */
export function createImpulseResponse(context: BaseAudioContext, seconds: number): AudioBuffer {
  const length = Math.max(1, Math.floor(context.sampleRate * seconds));
  const impulse = context.createBuffer(2, length, context.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel);
    for (let index = 0; index < length; index++) {
      // Bruit différent à gauche et à droite : la réverbération paraît large.
      data[index] = (Math.random() * 2 - 1) * Math.pow(1 - index / length, 3);
    }
  }
  return impulse;
}

/**
 * Reverb à convolution : le son direct (`dry`) et le son réverbéré (`wet`) sont
 * mélangés selon `mix`. Changer la durée recalcule la réponse impulsionnelle.
 */
export class ReverbEffect extends BaseEffect {
  private readonly convolver: ConvolverNode;
  private readonly dry: GainNode;
  private readonly wet: GainNode;
  private decay = 0;

  constructor(context: BaseAudioContext, id: string) {
    super(context, id, 'reverb');
    this.convolver = this.track(context.createConvolver());
    this.dry = this.track(context.createGain());
    this.wet = this.track(context.createGain());
    this.inner.connect(this.dry);
    this.inner.connect(this.convolver);
    this.convolver.connect(this.wet);
    this.dry.connect(this.output);
    this.wet.connect(this.output);
  }

  protected applyParams(params: Record<string, number>): void {
    const mix = params['mix'];
    // Mélange à puissance constante : le volume perçu reste stable quand on tourne le bouton.
    setAudioParam(this.dry.gain, Math.cos((mix * Math.PI) / 2), this.context);
    setAudioParam(this.wet.gain, Math.sin((mix * Math.PI) / 2), this.context);
    if (params['decay'] !== this.decay) {
      this.decay = params['decay'];
      this.convolver.buffer = createImpulseResponse(this.context, this.decay);
    }
  }
}
