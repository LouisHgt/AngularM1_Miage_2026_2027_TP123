import { AudioEffect, EffectState } from '../models/audio-effect.model';
import { EFFECT_DEFINITIONS } from './effect-definitions';

/**
 * Met une chaîne de nœuds d'effets en accord avec les états du store : crée les
 * effets ajoutés, débranche les effets retirés, applique les réglages, et ne
 * rebranche `input → effets → output` que si la liste ou l'ordre a changé.
 *
 * Même règle que le canal d'une piste dans `PlaybackEngineService` (A3) ; ici pour
 * la chaîne de l'entrée live (B4). Renvoie les effets dans l'ordre de la chaîne.
 *
 * `input` doit être réservé à la chaîne : pour rebrancher, on débranche **toutes**
 * ses sorties. Une autre branche partant de ce nœud (un vu-mètre…) serait coupée.
 */
export function syncEffectRack(
  current: readonly AudioEffect[],
  states: readonly EffectState[],
  input: AudioNode,
  output: AudioNode,
): AudioEffect[] {
  const byId = new Map(current.map((effect) => [effect.id, effect]));
  const wanted = new Set(states.map((state) => state.id));
  for (const effect of current) {
    if (!wanted.has(effect.id)) {
      effect.dispose();
    }
  }
  const next = states.map((state) => {
    const effect = byId.get(state.id) ?? EFFECT_DEFINITIONS[state.type].create(input.context, state.id);
    effect.update(state.params, state.bypass);
    return effect;
  });
  // Premier passage (`current` vide) : toujours brancher, même une chaîne vide (entrée → sortie).
  const rewired =
    current.length === 0 || next.length !== current.length || next.some((effect, index) => effect !== current[index]);
  if (rewired) {
    input.disconnect();
    for (const effect of next) {
      effect.output.disconnect();
    }
    let previous: AudioNode = input;
    for (const effect of next) {
      previous.connect(effect.input);
      previous = effect.output;
    }
    previous.connect(output);
  }
  return next;
}
