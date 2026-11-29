import { dbToGain, setAudioParam } from '../audio-param';
import { BaseEffect } from './base-effect';

/**
 * Compresseur : réduit l'écart entre les passages forts et faibles au-dessus du
 * seuil, puis un gain de compensation remonte le niveau général.
 */
export class CompressorEffect extends BaseEffect {
  private readonly compressor: DynamicsCompressorNode;
  private readonly makeup: GainNode;

  constructor(context: BaseAudioContext, id: string) {
    super(context, id, 'compressor');
    this.compressor = this.track(context.createDynamicsCompressor());
    this.compressor.knee.value = 6;
    this.makeup = this.track(context.createGain());
    this.inner.connect(this.compressor);
    this.compressor.connect(this.makeup);
    this.makeup.connect(this.output);
  }

  protected applyParams(params: Record<string, number>): void {
    setAudioParam(this.compressor.threshold, params['threshold'], this.context);
    setAudioParam(this.compressor.ratio, params['ratio'], this.context);
    // L'interface parle en millisecondes, la Web Audio API en secondes.
    setAudioParam(this.compressor.attack, params['attack'] / 1000, this.context);
    setAudioParam(this.compressor.release, params['release'] / 1000, this.context);
    setAudioParam(this.makeup.gain, dbToGain(params['makeup']), this.context);
  }
}
