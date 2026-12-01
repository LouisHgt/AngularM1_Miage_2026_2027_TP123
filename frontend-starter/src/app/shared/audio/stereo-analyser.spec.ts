import { METER_FLOOR_DB } from '../models/audio-levels.model';
import { METER_FFT_SIZE, SPECTRUM_FFT_SIZE, StereoAnalyser } from './stereo-analyser';

/** Faux nœud qui retient ses branchements (cible et numéro de sortie). */
interface FakeNode {
  kind: string;
  connections: { target: FakeNode; output?: number }[];
  connect: (target: FakeNode, output?: number) => FakeNode;
  disconnect: ReturnType<typeof vi.fn>;
  [key: string]: unknown;
}

function fakeContext() {
  const node = (kind: string, extra: Record<string, unknown> = {}): FakeNode => {
    const created: FakeNode = {
      kind,
      connections: [],
      connect(target, output) {
        created.connections.push({ target, output });
        return target;
      },
      disconnect: vi.fn(),
      ...extra,
    };
    return created;
  };
  /** Échantillons renvoyés par chaque analyseur, dans l'ordre de création. */
  const samples: number[][] = [];
  const analysers: FakeNode[] = [];
  const context = {
    sampleRate: 44100,
    analysers,
    samples,
    spectrumBins: [] as number[],
    createGain: () => node('gain', { channelCount: 1, channelCountMode: 'max', channelInterpretation: 'speakers' }),
    createChannelSplitter: (outputs: number) => node('splitter', { outputs }),
    createAnalyser: () => {
      const index = analysers.length;
      const analyser = node('analyser', {
        fftSize: 2048,
        smoothingTimeConstant: 0.8,
        minDecibels: -100,
        maxDecibels: -30,
        getFloatTimeDomainData: (target: Float32Array) => target.set(samples[index] ?? []),
        getByteFrequencyData: (target: Uint8Array) => target.set(context.spectrumBins),
      });
      // Comme le vrai nœud : la moitié de la taille de FFT, recalculée quand elle change.
      Object.defineProperty(analyser, 'frequencyBinCount', { get: () => (analyser['fftSize'] as number) / 2 });
      analysers.push(analyser);
      return analyser;
    },
  };
  return context;
}

const asContext = (context: ReturnType<typeof fakeContext>) => context as unknown as BaseAudioContext;
const asNode = (node: FakeNode) => node as unknown as AudioNode;

describe('StereoAnalyser', () => {
  let context: ReturnType<typeof fakeContext>;
  let analyser: StereoAnalyser;

  beforeEach(() => {
    context = fakeContext();
    analyser = new StereoAnalyser(asContext(context));
  });

  it('sépare la gauche et la droite vers deux analyseurs, et envoie le mix au spectre', () => {
    const input = analyser.input as unknown as FakeNode;
    const [left, right, spectrum] = context.analysers;
    const splitter = input.connections[0].target;

    expect(splitter.kind).toBe('splitter');
    expect(splitter['outputs']).toBe(2);
    expect(splitter.connections).toEqual([
      { target: left, output: 0 },
      { target: right, output: 1 },
    ]);
    expect(input.connections[1].target).toBe(spectrum);
  });

  it('force deux canaux en entrée : une source mono s’affiche des deux côtés', () => {
    const input = analyser.input as unknown as FakeNode;
    expect(input['channelCount']).toBe(2);
    expect(input['channelCountMode']).toBe('explicit');
    expect(input['channelInterpretation']).toBe('speakers');
  });

  it('règle les analyseurs : échantillons bruts pour les vu-mètres, FFT fine et lissée pour le spectre', () => {
    const [left, right, spectrum] = context.analysers;
    expect(left['fftSize']).toBe(METER_FFT_SIZE);
    expect(left['smoothingTimeConstant']).toBe(0);
    expect(right['smoothingTimeConstant']).toBe(0);
    expect(spectrum['fftSize']).toBe(SPECTRUM_FFT_SIZE);
    expect(spectrum['smoothingTimeConstant']).toBeGreaterThan(0);
  });

  it('ne touche pas au son : il écoute la source sans s’intercaler', () => {
    const source = fakeContext().createGain();
    analyser.attach(asNode(source));
    expect(source.connections).toEqual([{ target: analyser.input, output: undefined }]);
  });

  it('change de source sans doublon, et se détache proprement', () => {
    const first = fakeContext().createGain();
    const second = fakeContext().createGain();
    analyser.attach(asNode(first));
    analyser.attach(asNode(first));
    expect(first.connections).toHaveLength(1);

    analyser.attach(asNode(second));
    expect(first.disconnect).toHaveBeenCalledWith(analyser.input);
    expect(second.connections).toHaveLength(1);

    analyser.dispose();
    expect(second.disconnect).toHaveBeenCalledWith(analyser.input);
  });

  it('lit le niveau de chaque canal séparément', () => {
    context.samples[0] = Array.from({ length: METER_FFT_SIZE }, () => 0.5);
    context.samples[1] = [];
    const levels = analyser.readLevels();
    expect(levels.left.peak).toBeCloseTo(-6.02, 2);
    expect(levels.left.rms).toBeCloseTo(-6.02, 2);
    expect(levels.right).toEqual({ rms: METER_FLOOR_DB, peak: METER_FLOOR_DB });
  });

  it('lit le spectre en bandes de 0 à 1', () => {
    context.spectrumBins = Array.from({ length: SPECTRUM_FFT_SIZE / 2 }, () => 255);
    const bands = analyser.readSpectrum(16);
    expect(bands).toHaveLength(16);
    expect(bands.every((value) => value === 1)).toBe(true);
  });
});
