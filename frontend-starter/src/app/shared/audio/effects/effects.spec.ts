import { defaultParams, EFFECT_DEFINITIONS, formatParam } from '../effect-definitions';
import { CompressorEffect } from './compressor-effect';
import { EQ_BANDS, EqEffect } from './eq-effect';
import { FilterEffect } from './filter-effect';
import { ReverbEffect } from './reverb-effect';

/** Faux nœud qui retient ses branchements, pour suivre le chemin du son. */
interface FakeNode {
  kind: string;
  connections: FakeNode[];
  connect(target: FakeNode): FakeNode;
  disconnect(): void;
  [key: string]: unknown;
}

function recordingContext() {
  const nodes: FakeNode[] = [];
  const node = (kind: string, extra: Record<string, unknown> = {}): FakeNode => {
    const created: FakeNode = {
      kind,
      context,
      connections: [],
      connect(target) {
        created.connections.push(target);
        return target;
      },
      disconnect() {
        created.connections = [];
      },
      ...extra,
    };
    nodes.push(created);
    return created;
  };
  const param = (value: number) => ({ value });
  const context = {
    sampleRate: 1000,
    currentTime: 0,
    nodes,
    buffers: 0,
    createGain: () => node('gain', { gain: param(1) }),
    createBiquadFilter: () => node('biquad', { type: 'peaking', frequency: param(350), Q: param(1), gain: param(0) }),
    createDynamicsCompressor: () =>
      node('compressor', {
        threshold: param(-24),
        knee: param(30),
        ratio: param(12),
        attack: param(0.003),
        release: param(0.25),
      }),
    createConvolver: () => node('convolver', { buffer: null }),
    // Distorsion et delay (B4).
    createWaveShaper: () => node('shaper', { curve: null, oversample: 'none' }),
    createDelay: () => node('delay', { delayTime: param(0) }),
    createBuffer: (channels: number, length: number, sampleRate: number) => {
      context.buffers++;
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate, getChannelData: (index: number) => data[index] };
    },
  };
  return context;
}

const asContext = (context: ReturnType<typeof recordingContext>) => context as unknown as BaseAudioContext;
const fake = (node: AudioNode) => node as unknown as FakeNode;

/** Vrai si le son peut aller de `from` à `to` en suivant les branchements. */
function reaches(from: FakeNode, to: FakeNode, seen = new Set<FakeNode>()): boolean {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return from.connections.some((next) => reaches(next, to, seen));
}

describe('EqEffect', () => {
  it('branche une bande par filtre, en série, de l’entrée à la sortie', () => {
    const context = recordingContext();
    const eq = new EqEffect(asContext(context), 'eq');
    const filters = context.nodes.filter((node) => node.kind === 'biquad');
    expect(filters.map((filter) => filter['type'])).toEqual(EQ_BANDS.map((band) => band.type));
    expect(filters.map((filter) => (filter['frequency'] as { value: number }).value)).toEqual(
      EQ_BANDS.map((band) => band.frequency),
    );
    for (let index = 0; index < filters.length - 1; index++) {
      expect(filters[index].connections).toEqual([filters[index + 1]]);
    }
    expect(reaches(fake(eq.input), filters[0])).toBe(true);
    expect(filters.at(-1)!.connections).toEqual([fake(eq.output)]);
  });

  it('applique le gain de chaque bande', () => {
    const context = recordingContext();
    const eq = new EqEffect(asContext(context), 'eq');
    eq.update({ ...defaultParams('eq'), b1k: 4.5 }, false);
    const filters = context.nodes.filter((node) => node.kind === 'biquad');
    expect((filters[3]['gain'] as { value: number }).value).toBe(4.5);
    expect((filters[0]['gain'] as { value: number }).value).toBe(0);
  });
});

describe('contournement (bypass)', () => {
  it('fait passer le son directement de l’entrée à la sortie, puis le rétablit', () => {
    const context = recordingContext();
    const filter = new FilterEffect(asContext(context), 'f');
    const biquad = context.nodes.find((node) => node.kind === 'biquad')!;
    filter.update(defaultParams('filter'), true);
    expect(fake(filter.input).connections).toEqual([fake(filter.output)]);
    expect(reaches(fake(filter.input), biquad)).toBe(false);
    filter.update(defaultParams('filter'), false);
    expect(reaches(fake(filter.input), biquad)).toBe(true);
  });

  it('dispose débranche tous les nœuds de l’effet', () => {
    const context = recordingContext();
    const reverb = new ReverbEffect(asContext(context), 'r');
    reverb.dispose();
    expect(context.nodes.every((node) => node.connections.length === 0)).toBe(true);
  });
});

describe('FilterEffect', () => {
  it('est un passe-bas réglé par la coupure et la résonance', () => {
    const context = recordingContext();
    new FilterEffect(asContext(context), 'f').update({ cutoff: 800, resonance: 6 }, false);
    const biquad = context.nodes.find((node) => node.kind === 'biquad')!;
    expect(biquad['type']).toBe('lowpass');
    expect((biquad['frequency'] as { value: number }).value).toBe(800);
    expect((biquad['Q'] as { value: number }).value).toBe(6);
  });
});

describe('CompressorEffect', () => {
  it('convertit les millisecondes en secondes et le gain en dB', () => {
    const context = recordingContext();
    new CompressorEffect(asContext(context), 'c').update(
      { threshold: -30, ratio: 6, attack: 20, release: 300, makeup: 6 },
      false,
    );
    const compressor = context.nodes.find((node) => node.kind === 'compressor')!;
    const value = (key: string) => (compressor[key] as { value: number }).value;
    expect(value('threshold')).toBe(-30);
    expect(value('ratio')).toBe(6);
    expect(value('attack')).toBeCloseTo(0.02);
    expect(value('release')).toBeCloseTo(0.3);
    const makeup = compressor.connections[0];
    expect((makeup['gain'] as { value: number }).value).toBeCloseTo(1.995, 2);
  });
});

describe('ReverbEffect', () => {
  it('mélange son direct et réverbéré à puissance constante', () => {
    const context = recordingContext();
    new ReverbEffect(asContext(context), 'r').update({ mix: 0.5, decay: 1 }, false);
    const [dry, wet] = context.nodes.filter((node) => node.kind === 'gain').slice(3);
    const gain = (node: FakeNode) => (node['gain'] as { value: number }).value;
    expect(gain(dry)).toBeCloseTo(Math.SQRT1_2);
    expect(gain(wet)).toBeCloseTo(Math.SQRT1_2);
    expect(gain(dry) ** 2 + gain(wet) ** 2).toBeCloseTo(1);
  });

  it('ne recalcule la réponse impulsionnelle que si la durée change', () => {
    const context = recordingContext();
    const reverb = new ReverbEffect(asContext(context), 'r');
    reverb.update({ mix: 0.3, decay: 2 }, false);
    reverb.update({ mix: 0.8, decay: 2 }, false);
    expect(context.buffers).toBe(1);
    reverb.update({ mix: 0.8, decay: 3 }, false);
    expect(context.buffers).toBe(2);
    const convolver = context.nodes.find((node) => node.kind === 'convolver')!;
    expect((convolver['buffer'] as { length: number }).length).toBe(3000);
  });
});

describe('catalogue des effets', () => {
  it('chaque type a une fabrique et des valeurs par défaut dans ses bornes', () => {
    for (const definition of Object.values(EFFECT_DEFINITIONS)) {
      for (const spec of definition.params) {
        expect(spec.defaultValue).toBeGreaterThanOrEqual(spec.min);
        expect(spec.defaultValue).toBeLessThanOrEqual(spec.max);
      }
      const effect = definition.create(asContext(recordingContext()), 'x');
      expect(effect.type).toBe(definition.type);
    }
  });

  it('formate les valeurs avec leur unité', () => {
    expect(formatParam('Hz', 440)).toBe('440 Hz');
    expect(formatParam('Hz', 2500)).toBe('2.5 kHz');
    expect(formatParam('Hz', 12000)).toBe('12 kHz');
    expect(formatParam('dB', 3)).toBe('+3 dB');
    expect(formatParam('dB', -4.5)).toBe('-4.5 dB');
    expect(formatParam('%', 0.3)).toBe('30 %');
    expect(formatParam('ratio', 4)).toBe('4:1');
    expect(formatParam('s', 2)).toBe('2.0 s');
  });
});
