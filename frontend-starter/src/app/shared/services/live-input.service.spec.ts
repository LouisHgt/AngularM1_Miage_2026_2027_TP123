import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SILENT_LEVELS } from '../models/audio-levels.model';
import { LIVE_INPUT_ID } from '../models/live-input.model';
import { AudioContextService } from './audio-context.service';
import { LiveInputService, inputConstraints } from './live-input.service';
import { PlaybackEngineService } from './playback-engine.service';
import { StudioStore } from './studio.store';

/** Faux nœud audio : retient ses branchements et accepte tous les réglages. */
interface FakeNode {
  kind: string;
  connections: FakeNode[];
  connect(target: FakeNode): FakeNode;
  disconnect: ReturnType<typeof vi.fn>;
  [key: string]: unknown;
}

function fakeContext() {
  const nodes: FakeNode[] = [];
  const param = (value = 1) => ({ value });
  const node = (kind: string, extra: Record<string, unknown> = {}): FakeNode => {
    const created: FakeNode = {
      kind,
      context,
      connections: [],
      connect(target) {
        created.connections.push(target);
        return target;
      },
      disconnect: vi.fn(() => {
        created.connections = [];
      }),
      ...extra,
    };
    nodes.push(created);
    return created;
  };
  const context = {
    state: 'suspended',
    sampleRate: 44100,
    currentTime: 0,
    baseLatency: 0.01,
    outputLatency: 0.03,
    destination: {},
    nodes,
    resume: vi.fn(async () => {
      context.state = 'running';
    }),
    createMediaStreamSource: (stream: MediaStream) => node('source', { stream }),
    createGain: () => node('gain', { gain: param(), channelCount: 2, channelCountMode: 'max', channelInterpretation: 'speakers' }),
    createChannelSplitter: () => node('splitter'),
    createAnalyser: () =>
      node('analyser', {
        fftSize: 2048,
        frequencyBinCount: 1024,
        getFloatTimeDomainData: (target: Float32Array) => target.fill(0.5),
        getByteFrequencyData: (target: Uint8Array) => target.fill(0),
      }),
    createBiquadFilter: () => node('biquad', { type: 'peaking', frequency: param(350), Q: param(), gain: param(0) }),
    createWaveShaper: () => node('shaper', { curve: null, oversample: 'none' }),
    createDelay: () => node('delay', { delayTime: param(0) }),
    createDynamicsCompressor: () =>
      node('compressor', Object.fromEntries(['threshold', 'knee', 'ratio', 'attack', 'release'].map((key) => [key, param(0)]))),
    createConvolver: () => node('convolver', { buffer: null }),
    createBuffer: (channels: number, length: number) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { length, getChannelData: (index: number) => data[index] };
    },
  };
  return context;
}

function fakeStream(deviceId = 'interface-usb') {
  const track = {
    readyState: 'live',
    onended: null as (() => void) | null,
    stop: vi.fn(() => {
      track.readyState = 'ended';
    }),
    getSettings: () => ({ deviceId, latency: 0.012 }),
  };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  return { stream: stream as unknown as MediaStream, track };
}

describe('LiveInputService', () => {
  let context: ReturnType<typeof fakeContext>;
  let master: FakeNode;
  let engineOutput: ReturnType<typeof signal<unknown>>;
  let getUserMedia: ReturnType<typeof vi.fn>;
  let enumerateDevices: ReturnType<typeof vi.fn>;
  let service: LiveInputService;
  let store: StudioStore;
  let current: ReturnType<typeof fakeStream>;

  const nodesOf = (kind: string) => context.nodes.filter((node) => node.kind === kind);

  beforeEach(() => {
    context = fakeContext();
    master = { kind: 'master', connections: [], connect: (target) => target, disconnect: vi.fn() } as FakeNode;
    engineOutput = signal<unknown>(null);
    current = fakeStream();
    getUserMedia = vi.fn(async () => current.stream);
    enumerateDevices = vi.fn(async () => [
      { kind: 'audioinput', deviceId: 'interface-usb', label: 'Interface USB' },
      { kind: 'audioinput', deviceId: 'mic', label: '' },
      { kind: 'audiooutput', deviceId: 'casque', label: 'Casque' },
    ]);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, enumerateDevices, addEventListener: vi.fn() } });

    TestBed.configureTestingModule({
      providers: [
        { provide: AudioContextService, useValue: { getOrCreate: () => context } },
        { provide: PlaybackEngineService, useValue: { output: engineOutput, masterBus: vi.fn(() => master) } },
      ],
    });
    service = TestBed.inject(LiveInputService);
    store = TestBed.inject(StudioStore);
    TestBed.tick();
  });

  afterEach(() => vi.unstubAllGlobals());

  it('demande l’entrée sans le traitement de la voix du navigateur', async () => {
    await service.start('interface-usb');
    expect(getUserMedia).toHaveBeenCalledWith({
      audio: {
        deviceId: { exact: 'interface-usb' },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    expect(inputConstraints(null)).not.toHaveProperty('deviceId');
  });

  it('reprend le contexte audio (autoplay) et passe à l’état actif', async () => {
    await service.start();
    expect(context.resume).toHaveBeenCalled();
    expect(service.status()).toBe('on');
    expect(service.error()).toBe('');
    expect(service.deviceId()).toBe('interface-usb');
    expect(service.latencyMs()).toBe(40);
    expect(service.inputLatency()).toBeCloseTo(0.012); // annoncée par la piste du micro (Chrome)
  });

  it('branche source → gain mono → chaîne d’effets → sortie → écoute → master', async () => {
    await service.start();
    const [source] = nodesOf('source');
    const gain = source.connections[0];
    expect(gain['channelCount']).toBe(1);
    expect(gain['channelCountMode']).toBe('explicit');

    // Le gain va au début de la chaîne (réservé) et au vu-mètre d'entrée.
    expect(gain.connections).toHaveLength(2);
    const output = service.output() as unknown as FakeNode;
    expect(output).not.toBeNull();
    const monitor = output.connections[0];
    expect(monitor.connections).toEqual([master]);
  });

  it('applique la chaîne d’entrée du store : EQ, distorsion, delay', async () => {
    await service.start();
    expect(store.trackEffects(LIVE_INPUT_ID).map((effect) => effect.type)).toEqual(['eq', 'distortion', 'delay']);
    expect(nodesOf('shaper')).toHaveLength(1);
    expect(nodesOf('delay')).toHaveLength(1);
  });

  it('suit les changements de la chaîne en direct', async () => {
    await service.start();
    store.addEffect(LIVE_INPUT_ID, 'reverb');
    TestBed.tick();
    expect(nodesOf('convolver')).toHaveLength(1);
  });

  it('l’écoute est coupée par défaut, puis suit le bouton et le volume', async () => {
    await service.start();
    const monitor = (service.output() as unknown as FakeNode).connections[0];
    expect((monitor['gain'] as { value: number }).value).toBe(0);

    service.toggleMonitoring();
    service.setMonitorVolume(0.7);
    TestBed.tick();
    expect((monitor['gain'] as { value: number }).value).toBe(0.7);

    service.toggleMonitoring();
    TestBed.tick();
    expect((monitor['gain'] as { value: number }).value).toBe(0);
  });

  it('borne le gain d’entrée et l’applique', async () => {
    await service.start();
    const gain = nodesOf('source')[0].connections[0];
    service.setInputGain(10);
    TestBed.tick();
    expect(service.inputGain()).toBe(4);
    expect((gain['gain'] as { value: number }).value).toBe(4);
    service.setInputGain(-1);
    expect(service.inputGain()).toBe(0);
  });

  it('liste les entrées audio, avec un nom par défaut quand le navigateur n’en donne pas', async () => {
    await service.start();
    expect(service.devices()).toEqual([
      { id: 'interface-usb', label: 'Interface USB' },
      { id: 'mic', label: 'Entrée 2' },
    ]);
  });

  it('lit le niveau d’entrée quand elle est ouverte, le silence sinon', async () => {
    expect(service.readLevels()).toBe(SILENT_LEVELS);
    await service.start();
    expect(service.readLevels().left.peak).toBeCloseTo(-6.02, 2);
  });

  it('un refus d’autorisation donne un message clair', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('Permission denied', 'NotAllowedError'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await service.start();
    expect(service.status()).toBe('error');
    expect(service.error()).toContain('refusé');
    expect(service.output()).toBeNull();
  });

  it('sans capture possible (page non sécurisée), explique pourquoi', async () => {
    vi.stubGlobal('navigator', {});
    await service.start();
    expect(service.status()).toBe('error');
    expect(service.error()).toContain('https');
  });

  it('couper libère le micro et débranche tout', async () => {
    await service.start();
    const [source] = nodesOf('source');
    service.stop();
    expect(current.track.stop).toHaveBeenCalled();
    expect(source.disconnect).toHaveBeenCalled();
    expect(service.status()).toBe('off');
    expect(service.output()).toBeNull();
    expect(service.dryOutput()).toBeNull();
    expect(service.readLevels()).toBe(SILENT_LEVELS);
  });

  it('expose le son brut (après le gain, avant les effets) pour l’enregistrement (B5)', async () => {
    expect(service.dryOutput()).toBeNull();
    await service.start();
    const gain = nodesOf('source')[0].connections[0];
    expect(service.dryOutput()).toBe(gain);
    expect(service.output()).not.toBe(gain);
  });

  it('couper pendant la demande d’autorisation libère le flux arrivé en retard', async () => {
    let grant: (stream: MediaStream) => void = () => undefined;
    getUserMedia.mockImplementationOnce(() => new Promise<MediaStream>((resolve) => (grant = resolve)));
    const starting = service.start();
    await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalled());
    expect(service.status()).toBe('starting');
    service.stop();
    grant(current.stream);
    await starting;
    expect(current.track.stop).toHaveBeenCalled();
    expect(service.status()).toBe('off');
    expect(nodesOf('source')).toHaveLength(0);
  });

  it('changer d’entrée rouvre le flux sur la nouvelle', async () => {
    await service.start('interface-usb');
    const first = current;
    current = fakeStream('mic');
    await service.selectDevice('mic');
    expect(first.track.stop).toHaveBeenCalled();
    expect(getUserMedia).toHaveBeenLastCalledWith({ audio: expect.objectContaining({ deviceId: { exact: 'mic' } }) });
    expect(service.deviceId()).toBe('mic');
  });

  it('signale le changement d’entrée en cours, puis le termine (même en cas d’échec)', async () => {
    await service.start('interface-usb');
    current = fakeStream('mic');
    const switching = service.selectDevice('mic');
    expect(service.switching()).toBe(true);
    await switching;
    expect(service.switching()).toBe(false);
    expect(service.status()).toBe('on');

    getUserMedia.mockRejectedValueOnce(new DOMException('occupée', 'NotReadableError'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await service.selectDevice('interface-usb');
    expect(service.switching()).toBe(false);
    expect(service.status()).toBe('error');
  });

  it('choisir une entrée quand tout est coupé ne demande rien', async () => {
    await service.selectDevice('mic');
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(service.deviceId()).toBe('mic');
  });

  it('une entrée débranchée coupe proprement avec un message', async () => {
    await service.start();
    current.track.onended?.();
    expect(service.status()).toBe('error');
    expect(service.error()).toContain('débranchée');
    expect(service.output()).toBeNull();
  });

  it('l’écoute suit un nouveau bus master du moteur', async () => {
    await service.start();
    const monitor = (service.output() as unknown as FakeNode).connections[0];
    const other = { kind: 'master-2' } as FakeNode;
    engineOutput.set(other);
    TestBed.tick();
    expect(monitor.disconnect).toHaveBeenCalled();
    expect(monitor.connections).toEqual([other]);
  });
});
