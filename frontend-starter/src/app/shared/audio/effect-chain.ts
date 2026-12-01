import { EffectState, EffectType } from '../models/audio-effect.model';
import { EFFECT_DEFINITIONS, clampParam, defaultParams } from './effect-definitions';

/**
 * Opérations sur la chaîne d'effets d'une piste. Ce sont des fonctions pures
 * (elles renvoient une nouvelle chaîne) : faciles à tester et à ranger dans un Signal.
 *
 * Règle du cahier des charges : l'EQ est toujours le premier maillon. On ne peut
 * ni le retirer ni le déplacer, seulement le contourner.
 */

/** Identifiant de l'EQ d'une piste. */
export function eqId(trackId: string): string {
  return `${trackId}:eq`;
}

/** Chaîne d'une piste qui n'a encore aucun réglage : un EQ à plat. */
export function defaultChain(trackId: string): EffectState[] {
  return [{ id: eqId(trackId), type: 'eq', bypass: false, params: defaultParams('eq') }];
}

/**
 * Chaîne de l'entrée live au départ (cahier des charges, B4) : EQ, distorsion,
 * delay. Seul l'EQ est actif : un micro n'a pas besoin de distorsion, et on
 * active les effets voulus d'un clic.
 */
export function defaultInputChain(inputId: string): EffectState[] {
  return [
    ...defaultChain(inputId),
    { id: `${inputId}:distortion`, type: 'distortion', bypass: true, params: defaultParams('distortion') },
    { id: `${inputId}:delay`, type: 'delay', bypass: true, params: defaultParams('delay') },
  ];
}

export function addEffect(chain: EffectState[], type: EffectType, id: string): EffectState[] {
  if (type === 'eq') {
    return chain;
  }
  return [...chain, { id, type, bypass: false, params: defaultParams(type) }];
}

export function removeEffect(chain: EffectState[], effectId: string): EffectState[] {
  return chain.filter((effect) => effect.id !== effectId || effect.type === 'eq');
}

/** Déplace un effet d'une place vers le début (`-1`) ou la fin (`1`), sans jamais passer devant l'EQ. */
export function moveEffect(chain: EffectState[], effectId: string, direction: -1 | 1): EffectState[] {
  const index = chain.findIndex((effect) => effect.id === effectId);
  const target = index + direction;
  if (index < 0 || chain[index].type === 'eq' || target < 0 || target >= chain.length || chain[target].type === 'eq') {
    return chain;
  }
  const moved = [...chain];
  [moved[index], moved[target]] = [moved[target], moved[index]];
  return moved;
}

export function setEffectParam(chain: EffectState[], effectId: string, key: string, value: number): EffectState[] {
  return chain.map((effect) => {
    if (effect.id !== effectId) {
      return effect;
    }
    const spec = EFFECT_DEFINITIONS[effect.type].params.find((param) => param.key === key);
    if (!spec) {
      return effect;
    }
    return { ...effect, params: { ...effect.params, [key]: clampParam(spec, value) } };
  });
}

export function resetEffect(chain: EffectState[], effectId: string): EffectState[] {
  return chain.map((effect) => (effect.id === effectId ? { ...effect, params: defaultParams(effect.type) } : effect));
}

export function toggleBypass(chain: EffectState[], effectId: string): EffectState[] {
  return chain.map((effect) => (effect.id === effectId ? { ...effect, bypass: !effect.bypass } : effect));
}
