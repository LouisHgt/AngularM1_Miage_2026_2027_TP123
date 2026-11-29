import { AudioEffect, EffectParamSpec, EffectParamUnit, EffectType } from '../models/audio-effect.model';
import { CompressorEffect } from './effects/compressor-effect';
import { EQ_BANDS, EQ_MAX_GAIN, EqEffect } from './effects/eq-effect';
import { FilterEffect } from './effects/filter-effect';
import { ReverbEffect } from './effects/reverb-effect';

export interface EffectDefinition {
  type: EffectType;
  label: string;
  description: string;
  params: readonly EffectParamSpec[];
  create(context: BaseAudioContext, id: string): AudioEffect;
}

/** Catalogue des effets : paramètres, valeurs par défaut et fabrique des nœuds. */
export const EFFECT_DEFINITIONS: Record<EffectType, EffectDefinition> = {
  eq: {
    type: 'eq',
    label: 'EQ graphique',
    description: 'Toujours en tête de chaîne : sculpte le son de la piste bande par bande.',
    params: EQ_BANDS.map((band) => ({
      key: band.key,
      label: band.label,
      min: -EQ_MAX_GAIN,
      max: EQ_MAX_GAIN,
      step: 0.5,
      defaultValue: 0,
      unit: 'dB' as const,
    })),
    create: (context, id) => new EqEffect(context, id),
  },
  filter: {
    type: 'filter',
    label: 'Filtre',
    description: 'Passe-bas : coupe les aigus au-dessus de la fréquence de coupure.',
    params: [
      { key: 'cutoff', label: 'Coupure', min: 20, max: 20000, step: 1, defaultValue: 1200, unit: 'Hz', logarithmic: true },
      { key: 'resonance', label: 'Résonance', min: 0.1, max: 20, step: 0.1, defaultValue: 1, unit: 'q' },
    ],
    create: (context, id) => new FilterEffect(context, id),
  },
  compressor: {
    type: 'compressor',
    label: 'Compresseur',
    description: 'Resserre la dynamique au-dessus du seuil.',
    params: [
      { key: 'threshold', label: 'Seuil', min: -60, max: 0, step: 1, defaultValue: -24, unit: 'dB' },
      { key: 'ratio', label: 'Ratio', min: 1, max: 20, step: 0.5, defaultValue: 4, unit: 'ratio' },
      { key: 'attack', label: 'Attaque', min: 0, max: 200, step: 1, defaultValue: 10, unit: 'ms' },
      { key: 'release', label: 'Relâche', min: 10, max: 1000, step: 10, defaultValue: 250, unit: 'ms' },
      { key: 'makeup', label: 'Gain', min: 0, max: 24, step: 0.5, defaultValue: 0, unit: 'dB' },
    ],
    create: (context, id) => new CompressorEffect(context, id),
  },
  reverb: {
    type: 'reverb',
    label: 'Reverb',
    description: 'Ajoute l’acoustique d’une pièce.',
    params: [
      { key: 'mix', label: 'Mélange', min: 0, max: 1, step: 0.01, defaultValue: 0.3, unit: '%' },
      { key: 'decay', label: 'Durée', min: 0.3, max: 6, step: 0.1, defaultValue: 2, unit: 's' },
    ],
    create: (context, id) => new ReverbEffect(context, id),
  },
};

/** Effets qu'on peut ajouter après l'EQ. */
export const ADDABLE_EFFECTS: readonly EffectType[] = ['filter', 'compressor', 'reverb'];

export function defaultParams(type: EffectType): Record<string, number> {
  return Object.fromEntries(EFFECT_DEFINITIONS[type].params.map((spec) => [spec.key, spec.defaultValue]));
}

export function clampParam(spec: EffectParamSpec, value: number): number {
  return Math.min(spec.max, Math.max(spec.min, value));
}

export function formatParam(unit: EffectParamUnit, value: number): string {
  switch (unit) {
    case 'Hz':
      return value >= 1000 ? `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)} kHz` : `${Math.round(value)} Hz`;
    case 'dB':
      return `${value > 0 ? '+' : ''}${Number(value.toFixed(1))} dB`;
    case '%':
      return `${Math.round(value * 100)} %`;
    case 'ms':
      return `${Math.round(value)} ms`;
    case 's':
      return `${value.toFixed(1)} s`;
    case 'ratio':
      return `${Number(value.toFixed(1))}:1`;
    case 'q':
      return value.toFixed(1);
  }
}
