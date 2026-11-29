import { setAudioParam } from '../audio-param';
import { BaseEffect } from './base-effect';

/** Filtre passe-bas : coupe les aigus au-dessus de `cutoff`, avec une résonance réglable. */
export class FilterEffect extends BaseEffect {
  private readonly filter: BiquadFilterNode;

  constructor(context: BaseAudioContext, id: string) {
    super(context, id, 'filter');
    this.filter = this.track(context.createBiquadFilter());
    this.filter.type = 'lowpass';
    this.inner.connect(this.filter);
    this.filter.connect(this.output);
  }

  protected applyParams(params: Record<string, number>): void {
    setAudioParam(this.filter.frequency, params['cutoff'], this.context);
    setAudioParam(this.filter.Q, params['resonance'], this.context);
  }
}
