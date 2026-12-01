import { setAudioParam } from '../audio-param';
import { BaseEffect } from './base-effect';

export type EqBandType = 'lowshelf' | 'peaking' | 'highshelf';

export interface EqBand {
  /** Clé du paramètre de gain de la bande, en dB. */
  key: string;
  frequency: number;
  type: EqBandType;
  /** Largeur de la bande en cloche (ignorée par les filtres en plateau). */
  q: number;
  label: string;
}

/** Bandes de l'EQ graphique : un plateau grave, cinq cloches, un plateau aigu. */
export const EQ_BANDS: readonly EqBand[] = [
  { key: 'b60', frequency: 60, type: 'lowshelf', q: 0.7, label: '60 Hz' },
  { key: 'b150', frequency: 150, type: 'peaking', q: 1, label: '150 Hz' },
  { key: 'b400', frequency: 400, type: 'peaking', q: 1, label: '400 Hz' },
  { key: 'b1k', frequency: 1000, type: 'peaking', q: 1, label: '1 kHz' },
  { key: 'b2k5', frequency: 2500, type: 'peaking', q: 1, label: '2,5 kHz' },
  { key: 'b6k', frequency: 6000, type: 'peaking', q: 1, label: '6 kHz' },
  { key: 'b12k', frequency: 12000, type: 'highshelf', q: 0.7, label: '12 kHz' },
];

export const EQ_MAX_GAIN = 12;

/**
 * EQ graphique : un `BiquadFilterNode` par bande, branchés en série. À 0 dB,
 * chaque filtre laisse passer le son sans le modifier.
 */
export class EqEffect extends BaseEffect {
  private readonly filters: BiquadFilterNode[];

  constructor(context: BaseAudioContext, id: string) {
    super(context, id, 'eq');
    this.filters = EQ_BANDS.map((band) => {
      const filter = this.track(context.createBiquadFilter());
      filter.type = band.type;
      filter.frequency.value = band.frequency;
      filter.Q.value = band.q;
      filter.gain.value = 0;
      return filter;
    });
    let previous: AudioNode = this.inner;
    for (const filter of this.filters) {
      previous.connect(filter);
      previous = filter;
    }
    previous.connect(this.output);
  }

  protected applyParams(params: Record<string, number>): void {
    EQ_BANDS.forEach((band, index) => {
      setAudioParam(this.filters[index].gain, params[band.key] ?? 0, this.context);
    });
  }
}
