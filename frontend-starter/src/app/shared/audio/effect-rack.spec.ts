import { AudioEffect, EffectState } from '../models/audio-effect.model';
import { defaultParams } from './effect-definitions';
import { syncEffectRack } from './effect-rack';

/** Faux nœud : retient ses branchements. */
interface FakeNode {
  name: string;
  connections: FakeNode[];
  connect(target: FakeNode): FakeNode;
  disconnect: () => void;
  context?: unknown;
}

function fakeNode(name: string, context?: unknown): FakeNode {
  const node: FakeNode = {
    name,
    context,
    connections: [],
    connect(target) {
      node.connections.push(target);
      return target;
    },
    disconnect: vi.fn(() => {
      node.connections = [];
    }),
  };
  return node;
}

/** Contexte minimal : chaque nœud créé est un faux nœud qui accepte tous les réglages. */
function fakeContext() {
  const param = () => ({ value: 0 });
  const generic = (name: string) => Object.assign(fakeNode(name), { gain: param(), frequency: param(), Q: param() });
  const context = {
    sampleRate: 1000,
    currentTime: 0,
    createGain: () => generic('gain'),
    createBiquadFilter: () => generic('biquad'),
    createWaveShaper: () => Object.assign(fakeNode('shaper'), { curve: null, oversample: 'none' }),
    createDelay: () => Object.assign(fakeNode('delay'), { delayTime: param() }),
  };
  return context;
}

const state = (id: string, type: EffectState['type'], bypass = false): EffectState => ({
  id,
  type,
  bypass,
  params: defaultParams(type),
});

describe('syncEffectRack', () => {
  let context: ReturnType<typeof fakeContext>;
  let input: FakeNode;
  let output: FakeNode;
  const sync = (current: AudioEffect[], states: EffectState[]) =>
    syncEffectRack(current, states, input as unknown as AudioNode, output as unknown as AudioNode);

  beforeEach(() => {
    context = fakeContext();
    input = fakeNode('input', context);
    output = fakeNode('output', context);
  });

  it('branche entrée → effets dans l’ordre → sortie', () => {
    const effects = sync([], [state('eq', 'eq'), state('d', 'distortion'), state('e', 'delay')]);
    expect(effects.map((effect) => effect.type)).toEqual(['eq', 'distortion', 'delay']);
    expect(input.connections).toEqual([effects[0].input]);
    expect((effects[0].output as unknown as FakeNode).connections).toEqual([effects[1].input]);
    expect((effects[2].output as unknown as FakeNode).connections).toEqual([output]);
  });

  it('sans effet, l’entrée va directement à la sortie', () => {
    sync([], []);
    expect(input.connections).toEqual([output]);
  });

  it('garde les effets existants : un réglage ne recrée rien et ne rebranche rien', () => {
    const first = sync([], [state('eq', 'eq'), state('d', 'distortion')]);
    vi.mocked(input.disconnect).mockClear();
    const second = sync(first, [state('eq', 'eq'), { ...state('d', 'distortion'), params: { drive: 0.9, tone: 1000, level: 0 } }]);
    expect(second[1]).toBe(first[1]);
    expect(input.disconnect).not.toHaveBeenCalled();
  });

  it('retire et débranche un effet supprimé, puis rebranche la chaîne', () => {
    const first = sync([], [state('eq', 'eq'), state('d', 'distortion'), state('e', 'delay')]);
    const dispose = vi.spyOn(first[1], 'dispose');
    const second = sync(first, [state('eq', 'eq'), state('e', 'delay')]);
    expect(dispose).toHaveBeenCalled();
    expect(second).toEqual([first[0], first[2]]);
    expect((first[0].output as unknown as FakeNode).connections).toEqual([first[2].input]);
  });

  it('suit un changement d’ordre', () => {
    const first = sync([], [state('eq', 'eq'), state('d', 'distortion'), state('e', 'delay')]);
    const second = sync(first, [state('eq', 'eq'), state('e', 'delay'), state('d', 'distortion')]);
    expect((second[1].output as unknown as FakeNode).connections).toEqual([second[2].input]);
    expect((second[2].output as unknown as FakeNode).connections).toEqual([output]);
  });
});
