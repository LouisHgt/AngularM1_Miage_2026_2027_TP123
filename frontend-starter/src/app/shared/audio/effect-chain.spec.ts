import { EffectState } from '../models/audio-effect.model';
import {
  addEffect,
  defaultChain,
  defaultInputChain,
  eqId,
  moveEffect,
  removeEffect,
  resetEffect,
  setEffectParam,
  toggleBypass,
} from './effect-chain';

const ids = (chain: EffectState[]) => chain.map((effect) => effect.id);

describe('chaîne d’effets', () => {
  const base = () => addEffect(addEffect(defaultChain('voix'), 'filter', 'f'), 'reverb', 'r');

  it('une piste commence avec un EQ à plat', () => {
    const chain = defaultChain('voix');
    expect(chain).toEqual([{ id: eqId('voix'), type: 'eq', bypass: false, params: expect.any(Object) }]);
    expect(Object.values(chain[0].params).every((gain) => gain === 0)).toBe(true);
  });

  it('ajoute les effets après l’EQ, avec leurs valeurs par défaut', () => {
    const chain = base();
    expect(ids(chain)).toEqual(['voix:eq', 'f', 'r']);
    expect(chain[1].params).toEqual({ cutoff: 1200, resonance: 1 });
  });

  it('on ne peut pas ajouter un second EQ', () => {
    expect(addEffect(defaultChain('voix'), 'eq', 'x')).toHaveLength(1);
  });

  it('retire un effet, mais jamais l’EQ', () => {
    expect(ids(removeEffect(base(), 'f'))).toEqual(['voix:eq', 'r']);
    expect(ids(removeEffect(base(), 'voix:eq'))).toEqual(['voix:eq', 'f', 'r']);
  });

  it('déplace un effet sans jamais passer devant l’EQ', () => {
    expect(ids(moveEffect(base(), 'f', 1))).toEqual(['voix:eq', 'r', 'f']);
    expect(ids(moveEffect(base(), 'f', -1))).toEqual(['voix:eq', 'f', 'r']);
    expect(ids(moveEffect(base(), 'r', 1))).toEqual(['voix:eq', 'f', 'r']);
    expect(ids(moveEffect(base(), 'voix:eq', 1))).toEqual(['voix:eq', 'f', 'r']);
  });

  it('borne les paramètres et ignore une clé inconnue', () => {
    let chain = setEffectParam(base(), 'f', 'cutoff', 50000);
    chain = setEffectParam(chain, 'voix:eq', 'b1k', -40);
    chain = setEffectParam(chain, 'r', 'inconnu', 3);
    expect(chain[1].params['cutoff']).toBe(20000);
    expect(chain[0].params['b1k']).toBe(-12);
    expect(chain[2].params).not.toHaveProperty('inconnu');
  });

  it('contourne puis réactive un effet', () => {
    const bypassed = toggleBypass(base(), 'r');
    expect(bypassed[2].bypass).toBe(true);
    expect(toggleBypass(bypassed, 'r')[2].bypass).toBe(false);
  });

  it('réinitialise les réglages d’un effet', () => {
    const changed = setEffectParam(base(), 'f', 'resonance', 9);
    expect(resetEffect(changed, 'f')[1].params['resonance']).toBe(1);
  });

  it('ne modifie jamais la chaîne d’origine', () => {
    const chain = base();
    const copy = structuredClone(chain);
    moveEffect(chain, 'f', 1);
    setEffectParam(chain, 'f', 'cutoff', 300);
    expect(chain).toEqual(copy);
  });

  it('chaîne de l’entrée live : EQ actif, puis distorsion et delay prêts mais contournés', () => {
    const chain = defaultInputChain('live');
    expect(chain.map((effect) => effect.type)).toEqual(['eq', 'distortion', 'delay']);
    expect(chain.map((effect) => effect.bypass)).toEqual([false, true, true]);
    expect(chain[0].id).toBe(eqId('live'));
    // Les règles de la chaîne s'appliquent aussi : l'EQ reste en tête.
    expect(moveEffect(chain, 'live:distortion', -1)).toBe(chain);
  });
});
