import { EFFECT_DEFINITIONS, ADDABLE_EFFECTS, defaultParams } from '../effect-definitions';
import { DelayEffect, MAX_DELAY_SECONDS, MAX_FEEDBACK } from './delay-effect';
import { DISTORTION_CURVE_POINTS, DistortionEffect, distortionCurve } from './distortion-effect';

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
  return {
    sampleRate: 1000,
    currentTime: 0,
    nodes,
    delays: [] as number[],
    createGain: () => node('gain', { gain: param(1) }),
    createBiquadFilter: () => node('biquad', { type: 'peaking', frequency: param(350), Q: param(1), gain: param(0) }),
    createWaveShaper: () => node('shaper', { curve: null, oversample: 'none' }),
    createDelay(max: number) {
      this.delays.push(max);
      return node('delay', { delayTime: param(0) });
    },
  };
}

type Context = ReturnType<typeof recordingContext>;
const asContext = (context: Context) => context as unknown as BaseAudioContext;
const ofKind = (context: Context, kind: string) => context.nodes.filter((node) => node.kind === kind);

describe('distortionCurve', () => {
  it('est symétrique, passe par 0 et va de −1 à 1', () => {
    const curve = distortionCurve(0.5);
    expect(curve).toHaveLength(DISTORTION_CURVE_POINTS);
    expect(curve[0]).toBeCloseTo(-1, 5);
    expect(curve[curve.length - 1]).toBeCloseTo(1, 5);
    for (let index = 0; index < 50; index++) {
      expect(curve[index]).toBeCloseTo(-curve[curve.length - 1 - index], 5);
    }
  });

  it('est croissante : pas d’inversion du signal', () => {
    const curve = distortionCurve(1);
    for (let index = 1; index < curve.length; index++) {
      expect(curve[index]).toBeGreaterThanOrEqual(curve[index - 1]);
    }
  });

  it('sature plus fort quand la saturation monte : un signal faible est davantage amplifié', () => {
    const quarter = Math.round((DISTORTION_CURVE_POINTS - 1) * 0.55); // x ≈ 0,1
    expect(distortionCurve(1)[quarter]).toBeGreaterThan(distortionCurve(0.2)[quarter]);
    expect(distortionCurve(0.2)[quarter]).toBeGreaterThan(distortionCurve(0)[quarter]);
  });

  it('borne la saturation entre 0 et 1', () => {
    expect(distortionCurve(-3)).toEqual(distortionCurve(0));
    expect(distortionCurve(9)).toEqual(distortionCurve(1));
  });
});

describe('DistortionEffect', () => {
  it('saturation → tonalité (passe-bas) → niveau, suréchantillonnée', () => {
    const context = recordingContext();
    const effect = new DistortionEffect(asContext(context), 'd');
    const [shaper] = ofKind(context, 'shaper');
    const tone = ofKind(context, 'biquad')[0];
    expect(shaper['oversample']).toBe('4x');
    expect(tone['type']).toBe('lowpass');
    expect(shaper.connections).toEqual([tone]);
    const level = tone.connections[0];
    expect(level.connections).toEqual([effect.output]);
  });

  it('applique les réglages et ne recalcule la courbe que si la saturation change', () => {
    const context = recordingContext();
    const effect = new DistortionEffect(asContext(context), 'd');
    const [shaper] = ofKind(context, 'shaper');
    effect.update(defaultParams('distortion'), false);
    const curve = shaper['curve'];
    expect(curve).toBeInstanceOf(Float32Array);

    effect.update({ ...defaultParams('distortion'), tone: 2000, level: -12 }, false);
    expect(shaper['curve']).toBe(curve);
    const tone = ofKind(context, 'biquad')[0];
    expect((tone['frequency'] as { value: number }).value).toBe(2000);
    const level = tone.connections[0];
    expect((level['gain'] as { value: number }).value).toBeCloseTo(0.251, 3);

    effect.update({ ...defaultParams('distortion'), drive: 0.9 }, false);
    expect(shaper['curve']).not.toBe(curve);
  });
});

describe('DelayEffect', () => {
  it('réserve 2 s de retard et branche une boucle de réinjection', () => {
    const context = recordingContext();
    new DelayEffect(asContext(context), 'e');
    const [delay] = ofKind(context, 'delay');
    expect(context.delays).toEqual([MAX_DELAY_SECONDS]);
    const feedback = delay.connections.find((target) => target.connections.includes(delay));
    expect(feedback).toBeDefined();
  });

  it('applique temps, répétitions et mélange, avec des bornes', () => {
    const context = recordingContext();
    const effect = new DelayEffect(asContext(context), 'e');
    const [delay] = ofKind(context, 'delay');
    effect.update({ time: 500, feedback: 5, mix: 0 }, false);
    expect((delay['delayTime'] as { value: number }).value).toBe(0.5);
    const feedback = delay.connections.find((target) => target.connections.includes(delay))!;
    expect((feedback['gain'] as { value: number }).value).toBe(MAX_FEEDBACK);

    effect.update({ time: 5000, feedback: 0.3, mix: 1 }, false);
    expect((delay['delayTime'] as { value: number }).value).toBe(MAX_DELAY_SECONDS);
    // Mélange à 100 % : plus de son direct, seulement les répétitions.
    const wet = delay.connections.find((target) => target !== feedback)!;
    expect((wet['gain'] as { value: number }).value).toBeCloseTo(1, 5);
  });
});

describe('catalogue', () => {
  it('propose distorsion et delay, sur les pistes comme sur l’entrée', () => {
    expect(ADDABLE_EFFECTS).toContain('distortion');
    expect(ADDABLE_EFFECTS).toContain('delay');
    expect(EFFECT_DEFINITIONS.distortion.label).toBe('Distorsion');
    expect(EFFECT_DEFINITIONS.delay.label).toBe('Delay');
  });

  it('les valeurs par défaut sont dans les bornes', () => {
    for (const type of ['distortion', 'delay'] as const) {
      for (const spec of EFFECT_DEFINITIONS[type].params) {
        expect(spec.defaultValue).toBeGreaterThanOrEqual(spec.min);
        expect(spec.defaultValue).toBeLessThanOrEqual(spec.max);
      }
    }
  });
});
