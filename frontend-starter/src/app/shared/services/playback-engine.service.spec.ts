import { TestBed } from '@angular/core/testing';
import { STRETCH_FACTORY } from '../audio/stretch';
import { StudioTrack } from '../models/studio-track.model';
import { AudioContextService } from './audio-context.service';
import { LOOP_LOOKAHEAD, PlaybackEngineService, START_DELAY } from './playback-engine.service';
import { StudioStore } from './studio.store';

function fakeSource() {
  return {
    buffer: null as AudioBuffer | null,
    loop: false,
    loopStart: 0,
    loopEnd: 0,
    onended: null as (() => void) | null,
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
}

function fakeContext() {
  const context = {
    state: 'running',
    currentTime: 10,
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    sources: [] as ReturnType<typeof fakeSource>[],
    gains: [] as { gain: { value: number }; connect: ReturnType<typeof vi.fn> }[],
    createGain: vi.fn(() => {
      const node = { context, gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() };
      context.gains.push(node);
      return node;
    }),
    panners: [] as { pan: { value: number }; connect: ReturnType<typeof vi.fn> }[],
    createStereoPanner: vi.fn(() => {
      const node = { context, pan: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() };
      context.panners.push(node);
      return node;
    }),
    createBufferSource: vi.fn(() => {
      const source = fakeSource();
      context.sources.push(source);
      return source;
    }),
    // Nœuds des effets (A3) : l'EQ par défaut crée un filtre par bande.
    sampleRate: 44100,
    filters: [] as { type: string; gain: { value: number }; connect: ReturnType<typeof vi.fn> }[],
    createBiquadFilter: vi.fn(() => {
      const node = {
        context,
        type: 'peaking',
        frequency: { value: 350 },
        Q: { value: 1 },
        gain: { value: 0 },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      context.filters.push(node);
      return node;
    }),
    createDynamicsCompressor: vi.fn(() => ({
      context,
      ...Object.fromEntries(['threshold', 'knee', 'ratio', 'attack', 'release'].map((key) => [key, { value: 0 }])),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createConvolver: vi.fn(() => ({ context, buffer: null, connect: vi.fn(), disconnect: vi.fn() })),
    createBuffer: vi.fn((channels: number, length: number) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { length, getChannelData: (index: number) => data[index] };
    }),
  };
  return context;
}

type FakeContext = ReturnType<typeof fakeContext>;

/** Faux lecteur Signalsmith (A5) : on vérifie ce que le moteur lui demande. */
function fakeStretch() {
  return {
    connect: vi.fn(),
    disconnect: vi.fn(),
    schedule: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
    addBuffers: vi.fn().mockResolvedValue(0),
    dropBuffers: vi.fn().mockResolvedValue(undefined),
    latency: vi.fn().mockResolvedValue(0.12),
  };
}
type FakeStretch = ReturnType<typeof fakeStretch>;

/** Gain (volume) de la piste n : c'est le nœud branché sur sa balance. */
function channelGain(context: FakeContext, index: number) {
  const gain = context.gains.find((node) => node.connect.mock.calls.some(([target]) => target === context.panners[index]));
  if (!gain) {
    throw new Error(`Aucun gain branché sur la balance ${index}`);
  }
  return gain;
}

const track = (id: string, duration = 100, kind: StudioTrack['kind'] = 'stem'): StudioTrack => ({
  id,
  name: id,
  kind,
  buffer: { duration } as AudioBuffer,
});

describe('PlaybackEngineService', () => {
  let context: ReturnType<typeof fakeContext>;
  let store: StudioStore;
  let engine: PlaybackEngineService;

  let stretches: FakeStretch[];
  let stretchFactory: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    context = fakeContext();
    stretches = [];
    stretchFactory = vi.fn(async () => {
      const node = fakeStretch();
      stretches.push(node);
      return node;
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: AudioContextService, useValue: { getOrCreate: () => context } },
        { provide: STRETCH_FACTORY, useValue: stretchFactory },
      ],
    });
    store = TestBed.inject(StudioStore);
    engine = TestBed.inject(PlaybackEngineService);
    store.addTrack(track('voix'));
    store.addTrack(track('batterie'));
    TestBed.tick();
  });

  afterEach(() => vi.useRealTimers());

  it('démarre toutes les pistes au même instant et au même offset', async () => {
    await engine.play();

    expect(context.sources).toHaveLength(2);
    for (const source of context.sources) {
      expect(source.start).toHaveBeenCalledWith(10 + START_DELAY, 0);
    }
    expect(engine.isPlaying()).toBe(true);
    expect(store.mixer().isPlaying).toBe(true);
  });

  it('reprend un contexte suspendu (règle d’autoplay) avant de jouer', async () => {
    context.state = 'suspended';
    await engine.play();
    expect(context.resume).toHaveBeenCalled();
  });

  it('calcule la position depuis l’horloge audio', async () => {
    await engine.play();
    context.currentTime = 10 + START_DELAY + 3;
    vi.advanceTimersByTime(50);
    expect(engine.position()).toBeCloseTo(3);
  });

  it('pause garde la position et la lecture reprend à cet endroit', async () => {
    await engine.play();
    context.currentTime = 10 + START_DELAY + 7;
    engine.pause();

    expect(engine.isPlaying()).toBe(false);
    expect(engine.position()).toBeCloseTo(7);
    expect(context.sources[0].stop).toHaveBeenCalled();

    await engine.play();
    expect(context.sources[2].start).toHaveBeenCalledWith(expect.any(Number), expect.closeTo(7));
  });

  it('stop arrête les sources et revient au début', async () => {
    await engine.play();
    context.currentTime = 30;
    engine.stop();

    expect(context.sources.every((source) => source.stop.mock.calls.length === 1)).toBe(true);
    expect(engine.isPlaying()).toBe(false);
    expect(engine.position()).toBe(0);
  });

  it('seek pendant la lecture relance toutes les pistes à la nouvelle position', async () => {
    await engine.play();
    await engine.seek(42);

    expect(context.sources).toHaveLength(4);
    expect(context.sources[2].start).toHaveBeenCalledWith(expect.any(Number), 42);
    expect(context.sources[3].start).toHaveBeenCalledWith(expect.any(Number), 42);
    expect(engine.isPlaying()).toBe(true);
  });

  it('seek à l’arrêt déplace seulement la position, bornée à la durée', async () => {
    await engine.seek(500);
    expect(engine.position()).toBe(100);
    await engine.seek(-3);
    expect(engine.position()).toBe(0);
    expect(context.sources).toHaveLength(0);
  });

  it('la durée est celle de la piste la plus longue', () => {
    store.addTrack(track('prise', 180));
    expect(engine.duration()).toBe(180);
  });

  it('ne démarre pas une piste plus courte que la position', async () => {
    store.addTrack(track('courte', 20));
    TestBed.tick();
    await engine.seek(50);
    await engine.play();
    expect(context.sources).toHaveLength(2);
  });

  it('s’arrête et revient au début à la fin du morceau', async () => {
    await engine.play();
    context.currentTime = 10 + START_DELAY + 100;
    vi.advanceTimersByTime(50);
    expect(engine.isPlaying()).toBe(false);
    expect(engine.position()).toBe(0);
  });

  it('une piste ajoutée pendant la lecture (stem, prise) est jouée en synchro', async () => {
    await engine.play();
    context.currentTime = 10 + START_DELAY + 5;
    store.addTrack(track('basse'));
    TestBed.tick();
    await Promise.resolve();

    const restarted = context.sources.slice(2);
    expect(restarted).toHaveLength(3);
    for (const source of restarted) {
      expect(source.start).toHaveBeenCalledWith(expect.any(Number), expect.closeTo(5));
    }
  });

  it('vider le studio coupe le son', async () => {
    await engine.play();
    engine.stop();
    store.clear();
    TestBed.tick();
    expect(context.sources.every((source) => source.stop.mock.calls.length > 0)).toBe(true);
  });

  it('une pause pendant la reprise du contexte annule le démarrage', async () => {
    context.state = 'suspended';
    const starting = engine.play();
    engine.stop();
    await starting;
    expect(context.sources).toHaveLength(0);
    expect(engine.isPlaying()).toBe(false);
  });

  it('signale une erreur de lecture', async () => {
    context.createBufferSource = vi.fn(() => {
      throw new Error('Web Audio indisponible');
    });
    await engine.play();
    expect(engine.error()).toBe('Web Audio indisponible');
    expect(engine.isPlaying()).toBe(false);
  });

  describe('mute et solo', () => {
    /** Gain de la piste n (le gain 0 est le bus maître). */
    const trackGain = (index: number) => channelGain(context, index).gain.value;

    it('chaque piste passe par son gain puis sa balance, puis le bus maître', async () => {
      await engine.play();
      const master = context.gains[0];
      expect(context.panners).toHaveLength(2);
      expect(channelGain(context, 0)).not.toBe(channelGain(context, 1));
      expect(context.panners[0].connect).toHaveBeenCalledWith(master);
      expect(context.panners[1].connect).toHaveBeenCalledWith(master);
    });

    it('expose le bus maître pour les vu-mètres (B3), une fois créé à la première lecture', async () => {
      expect(engine.output()).toBeNull();
      await engine.play();
      expect(engine.output()).toBe(context.gains[0]);
      engine.pause();
      await engine.play();
      expect(engine.output()).toBe(context.gains[0]);
    });

    it('positionNow() lit l’horloge audio à l’instant, sans attendre le minuteur (B5)', async () => {
      store.updateMixer({ position: 4 });
      expect(engine.positionNow()).toBe(4);
      await engine.seek(20);
      await engine.play();
      context.currentTime = 10 + START_DELAY + 1.234;
      // Le minuteur (50 ms) n'a pas encore tourné : position() est en retard, positionNow() non.
      expect(engine.position()).toBe(20);
      expect(engine.positionNow()).toBeCloseTo(21.234);
    });

    it('masterBus() crée le bus maître avant toute lecture, pour l’écoute de l’entrée live (B4)', async () => {
      const master = engine.masterBus();
      expect(master).toBe(context.gains[0]);
      expect(master.connect).toHaveBeenCalledWith(context.destination);
      expect(engine.output()).toBe(master);
      expect(engine.masterBus()).toBe(master);
      // La lecture réutilise ce même bus : pas de second bus maître.
      await engine.play();
      expect(context.panners[0].connect).toHaveBeenCalledWith(master);
    });

    it('une piste coupée démarre avec un gain à 0', async () => {
      store.updateMixer({ mutedTrackIds: ['voix'] });
      await engine.play();
      expect(trackGain(0)).toBe(0);
      expect(trackGain(1)).toBe(1);
    });

    it('mute et solo s’appliquent pendant la lecture sans la relancer', async () => {
      await engine.play();
      store.updateMixer({ soloTrackIds: ['batterie'] });
      TestBed.tick();
      expect(trackGain(0)).toBe(0);
      expect(trackGain(1)).toBe(1);
      expect(context.sources).toHaveLength(2);
    });

    it('coupe l’original quand les stems arrivent, pour ne pas doubler le son', () => {
      store.clear();
      store.addTrack(track('morceau', 100, 'original'));
      TestBed.tick();
      expect(engine.audibleIds().has('morceau')).toBe(true);

      store.addTrack(track('voix'));
      store.addTrack(track('basse'));
      TestBed.tick();
      expect(store.mixer().mutedTrackIds).toEqual(['morceau']);
      expect([...engine.audibleIds()]).toEqual(['voix', 'basse']);
    });

    it('réactive l’original quand les stems disparaissent (brouillon supprimé)', () => {
      store.clear();
      store.addTrack(track('morceau', 100, 'original'));
      TestBed.tick();
      store.addTrack(track('voix'));
      TestBed.tick();
      expect(store.mixer().mutedTrackIds).toEqual(['morceau']);
      store.removeTrack('voix');
      TestBed.tick();
      expect(store.mixer().mutedTrackIds).toEqual([]);
      expect([...engine.audibleIds()]).toEqual(['morceau']);
    });

    it('laisse coupé un original que l’utilisateur avait coupé lui-même', () => {
      store.clear();
      store.addTrack(track('morceau', 100, 'original'));
      TestBed.tick();
      store.toggleMute('morceau');
      TestBed.tick();
      store.addTrack(track('voix'));
      TestBed.tick();
      store.removeTrack('voix');
      TestBed.tick();
      expect(store.mixer().mutedTrackIds).toEqual(['morceau']);
    });

    it('ne recoupe pas l’original si l’utilisateur l’a réactivé', () => {
      store.clear();
      store.addTrack(track('morceau', 100, 'original'));
      store.addTrack(track('voix'));
      TestBed.tick();
      store.updateMixer({ mutedTrackIds: [] });
      store.addTrack(track('prise', 100, 'recording'));
      TestBed.tick();
      expect(store.mixer().mutedTrackIds).toEqual([]);
    });
  });

  describe('volume et balance (A2)', () => {
    const trackGain = (index: number) => channelGain(context, index).gain.value;

    it('démarre chaque piste avec son volume et sa balance', async () => {
      store.setTrackVolume('voix', 0.4);
      store.setTrackPan('batterie', -0.5);
      await engine.play();
      expect(trackGain(0)).toBe(0.4);
      expect(trackGain(1)).toBe(1);
      expect(context.panners[0].pan.value).toBe(0);
      expect(context.panners[1].pan.value).toBe(-0.5);
    });

    it('applique volume et balance pendant la lecture sans la relancer', async () => {
      await engine.play();
      store.setTrackVolume('batterie', 1.2);
      store.setTrackPan('voix', 0.8);
      TestBed.tick();
      expect(trackGain(1)).toBe(1.2);
      expect(context.panners[0].pan.value).toBe(0.8);
      expect(context.sources).toHaveLength(2);
    });

    it('une piste coupée reste à 0 même si on monte son volume', async () => {
      store.toggleMute('voix');
      await engine.play();
      store.setTrackVolume('voix', 1.5);
      TestBed.tick();
      expect(trackGain(0)).toBe(0);
      store.toggleMute('voix');
      TestBed.tick();
      expect(trackGain(0)).toBe(1.5);
    });

    it('le volume général règle le bus maître', async () => {
      await engine.play();
      store.setMasterVolume(0.3);
      TestBed.tick();
      expect(context.gains[0].gain.value).toBe(0.3);
    });

    it('lisse les changements quand le navigateur sait le faire, pour éviter les clics', async () => {
      await engine.play();
      const param = channelGain(context, 0).gain as { value: number; setTargetAtTime?: ReturnType<typeof vi.fn> };
      param.setTargetAtTime = vi.fn();
      store.setTrackVolume('voix', 0.2);
      TestBed.tick();
      expect(param.setTargetAtTime).toHaveBeenCalledWith(0.2, context.currentTime, expect.any(Number));
    });
  });

  describe('chaîne d’effets (A3)', () => {
    const eqFilters = () => context.filters.length;

    it('chaque piste traverse un EQ (7 bandes) avant son volume', async () => {
      await engine.play();
      expect(eqFilters()).toBe(14);
      expect(context.filters.slice(0, 7).map((filter) => filter.type)).toEqual([
        'lowshelf',
        'peaking',
        'peaking',
        'peaking',
        'peaking',
        'peaking',
        'highshelf',
      ]);
    });

    it('garde les canaux et leurs effets pendant un déplacement : seules les sources changent', async () => {
      await engine.play();
      await engine.seek(30);
      engine.pause();
      await engine.play();
      expect(context.sources).toHaveLength(6);
      expect(eqFilters()).toBe(14);
    });

    it('ajoute un effet pendant la lecture sans relancer les sources', async () => {
      await engine.play();
      store.addEffect('voix', 'filter');
      TestBed.tick();
      expect(eqFilters()).toBe(15);
      expect(context.filters[14].type).toBe('lowpass');
      expect(context.sources).toHaveLength(2);
    });

    it('applique un réglage d’EQ en direct', async () => {
      await engine.play();
      store.setEffectParam('voix', 'voix:eq', 'b1k', 5);
      TestBed.tick();
      expect(context.filters[3].gain.value).toBe(5);
    });

    it('retirer une piste débranche son canal et ses effets', async () => {
      await engine.play();
      const filter = context.filters[0] as unknown as { disconnect: ReturnType<typeof vi.fn> };
      store.removeTrack('voix');
      TestBed.tick();
      expect(filter.disconnect).toHaveBeenCalled();
    });
  });

  describe('boucle A–B (A4)', () => {
    /** Avance l'horloge audio de `seconds` après le départ commun. */
    const playFor = (seconds: number) => {
      context.currentTime = 10 + START_DELAY + seconds;
      vi.advanceTimersByTime(50);
    };

    it('confie la boucle aux sources (loop, loopStart, loopEnd) : pas de coupure', async () => {
      store.setLoop(20, 30, 100);
      await engine.seek(20);
      await engine.play();
      for (const source of context.sources) {
        expect(source).toMatchObject({ loop: true, loopStart: 20, loopEnd: 30 });
        expect(source.start).toHaveBeenCalledWith(10 + START_DELAY, 20);
      }
    });

    it('la position revient à A après B, et la lecture ne s’arrête jamais', async () => {
      store.setLoop(20, 30, 100);
      await engine.seek(20);
      await engine.play();
      playFor(12);
      expect(engine.position()).toBeCloseTo(22);
      playFor(200);
      expect(engine.isPlaying()).toBe(true);
      expect(engine.position()).toBeGreaterThanOrEqual(20);
      expect(engine.position()).toBeLessThan(30);
    });

    it('partir avant A joue jusqu’à B puis boucle', async () => {
      store.setLoop(20, 30, 100);
      await engine.play();
      expect(context.sources[0].loop).toBe(true);
      playFor(31);
      expect(engine.position()).toBeCloseTo(21);
    });

    it('partir après B joue normalement jusqu’à la fin', async () => {
      store.setLoop(20, 30, 100);
      await engine.seek(50);
      await engine.play();
      expect(context.sources[0].loop).toBe(false);
      playFor(10);
      expect(engine.position()).toBeCloseTo(60);
    });

    it('activer la boucle pendant la lecture modifie les sources sans les relancer', async () => {
      await engine.seek(22);
      await engine.play();
      playFor(2);
      store.setLoop(20, 30, 100);
      TestBed.tick();
      expect(context.sources).toHaveLength(2);
      expect(context.sources[0]).toMatchObject({ loop: true, loopStart: 20, loopEnd: 30 });
      context.currentTime += 7;
      vi.advanceTimersByTime(50);
      expect(engine.position()).toBeCloseTo(21);
    });

    it('une boucle posée avant la tête de lecture y ramène la lecture', async () => {
      await engine.seek(60);
      await engine.play();
      store.setLoop(20, 30, 100);
      TestBed.tick();
      await Promise.resolve();
      expect(context.sources).toHaveLength(4);
      expect(context.sources[2].start).toHaveBeenCalledWith(expect.any(Number), 20);
    });

    it('désactiver la boucle laisse la lecture continuer tout droit', async () => {
      store.setLoop(20, 30, 100);
      await engine.seek(25);
      await engine.play();
      store.toggleLoop();
      TestBed.tick();
      expect(context.sources[0].loop).toBe(false);
      playFor(10);
      expect(engine.position()).toBeCloseTo(35);
    });
  });

  describe('vitesse et tonalité (A5)', () => {
    /** Départ commun des lecteurs Signalsmith : leur retard (0,12 s) dépasse START_DELAY. */
    const when = 10 + 0.12;
    const flush = async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    };

    it('à 100 % et sans transposition, les sources natives suffisent', async () => {
      await engine.play();
      expect(stretchFactory).not.toHaveBeenCalled();
      expect(context.sources).toHaveLength(2);
    });

    it('à 80 %, chaque piste est jouée par un lecteur Signalsmith synchronisé', async () => {
      store.setPlaybackRate(0.8);
      await engine.seek(20);
      await engine.play();
      expect(context.sources).toHaveLength(0);
      expect(stretches).toHaveLength(2);
      for (const node of stretches) {
        expect(node.schedule).toHaveBeenCalledWith({
          active: true,
          output: when,
          outputTime: when,
          input: 20,
          rate: 0.8,
          semitones: 0,
          loopStart: 0,
          loopEnd: 0,
        });
      }
    });

    it('branche le lecteur sur le canal de la piste et lui confie ses échantillons', async () => {
      const left = new Float32Array([0.1, 0.2]);
      const right = new Float32Array([0.3, 0.4]);
      store.clear();
      store.addTrack({
        id: 'stéréo',
        name: 'stéréo',
        kind: 'stem',
        buffer: { duration: 100, numberOfChannels: 2, getChannelData: (i: number) => [left, right][i] } as unknown as AudioBuffer,
      });
      TestBed.tick();
      store.setSemitones(-2);
      await engine.play();
      expect(stretches[0].addBuffers).toHaveBeenCalledWith([left, right]);
      const input = stretches[0].connect.mock.calls[0][0];
      expect(context.gains).toContain(input);
    });

    it('la position avance à la vitesse choisie', async () => {
      store.setPlaybackRate(0.5);
      await engine.play();
      context.currentTime = when + 10;
      vi.advanceTimersByTime(50);
      expect(engine.position()).toBeCloseTo(5);
    });

    it('change vitesse et tonalité en direct, sans recréer les lecteurs', async () => {
      store.setPlaybackRate(0.8);
      await engine.play();
      context.currentTime = when + 10;
      store.setPlaybackRate(0.6);
      store.setSemitones(3);
      TestBed.tick();
      expect(stretchFactory).toHaveBeenCalledTimes(2);
      expect(stretches[0].schedule).toHaveBeenLastCalledWith({ output: when + 10, rate: 0.6, semitones: 3 });
      context.currentTime = when + 20;
      vi.advanceTimersByTime(50);
      expect(engine.position()).toBeCloseTo(8 + 6);
    });

    it('revenir à 100 % repasse sur les sources natives, à la même position', async () => {
      store.setPlaybackRate(0.5);
      await engine.play();
      context.currentTime = when + 4;
      store.setPlaybackRate(1);
      TestBed.tick();
      await flush();
      expect(stretches[0].stop).toHaveBeenCalled();
      expect(context.sources).toHaveLength(2);
      expect(context.sources[0].start).toHaveBeenCalledWith(expect.any(Number), expect.closeTo(2));
    });

    it('garde ses lecteurs d’un déplacement à l’autre', async () => {
      store.setSemitones(1);
      await engine.play();
      await engine.seek(40);
      engine.pause();
      await engine.play();
      expect(stretchFactory).toHaveBeenCalledTimes(2);
      expect(stretches[0].addBuffers).toHaveBeenCalledTimes(1);
    });

    it('transmet la boucle A–B aux lecteurs', async () => {
      store.setPlaybackRate(0.75);
      store.setLoop(10, 20, 100);
      await engine.play();
      expect(stretches[0].schedule).toHaveBeenCalledWith(expect.objectContaining({ loopStart: 10, loopEnd: 20 }));
      context.currentTime = when + 30 / 0.75;
      vi.advanceTimersByTime(50);
      expect(engine.position()).toBeCloseTo(10);
    });

    it('indique la préparation pendant le premier chargement', async () => {
      // Un chargement par piste : on les retient tous pour les terminer ensemble.
      const pending: (() => void)[] = [];
      stretchFactory.mockImplementation(
        () =>
          new Promise((resolve) => {
            pending.push(() => resolve(fakeStretch()));
          }),
      );
      store.setPlaybackRate(0.9);
      const playing = engine.play();
      await flush();
      expect(engine.preparing()).toBe(true);
      expect(pending).toHaveLength(2);
      pending.forEach((release) => release());
      await playing;
      expect(engine.preparing()).toBe(false);
    });

    it('signale un échec de chargement et réessaie la fois suivante', async () => {
      stretchFactory.mockRejectedValueOnce(new Error('AudioWorklet indisponible'));
      store.setPlaybackRate(0.9);
      await engine.play();
      expect(engine.error()).toBe('AudioWorklet indisponible');
      expect(engine.isPlaying()).toBe(false);
      await flush();
      await engine.play();
      expect(engine.isPlaying()).toBe(true);
    });
  });
  describe('prises (B5) : placées sur le morceau, jouées sans vitesse ni tonalité', () => {
    const when = 10 + START_DELAY;
    const take = (startAt: number, duration = 20, recordedRate = 1): StudioTrack => ({
      id: 'prise',
      name: 'Prise 1',
      kind: 'recording',
      buffer: { duration } as AudioBuffer,
      startAt,
      recordedRate,
    });
    /** Source de la prise : la dernière créée pour son tampon. */
    const takeSources = () => context.sources.filter((source) => source.buffer?.duration === 20);

    it('démarre la prise quand le morceau atteint sa position', async () => {
      store.addTrack(take(30));
      await engine.play();
      expect(context.sources).toHaveLength(3);
      expect(takeSources()[0].start).toHaveBeenCalledWith(when + 30, 0);
      expect(context.sources[0].start).toHaveBeenCalledWith(when, 0);
    });

    it('reprend au bon moment de la prise si la lecture part au milieu', async () => {
      store.addTrack(take(30));
      await engine.seek(40);
      await engine.play();
      expect(takeSources()[0].start).toHaveBeenCalledWith(when, 10);
    });

    it('une prise qui commence avant le morceau (latence) est jouée à partir du bon endroit', async () => {
      store.addTrack(take(-0.03));
      await engine.play();
      expect(takeSources()[0].start.mock.calls[0][1]).toBeCloseTo(0.03);
    });

    it('la durée du studio compte la fin des prises', () => {
      store.addTrack(take(90));
      expect(engine.duration()).toBe(110);
    });

    it('morceau ralenti ou transposé : la prise n’a pas de lecteur Signalsmith, elle garde son son', async () => {
      store.addTrack(take(30, 20, 0.8));
      store.setPlaybackRate(0.8);
      store.setSemitones(2);
      await engine.seek(20);
      await engine.play();
      expect(stretches).toHaveLength(2); // les deux stems seulement
      const stretched = 10 + 0.12;
      // Le morceau atteint 30 s dans (30 − 20) / 0,8 = 12,5 s ; la prise part de son début.
      const [source] = takeSources();
      expect(source.start.mock.calls[0][0]).toBeCloseTo(stretched + 12.5);
      expect(source.start.mock.calls[0][1]).toBe(0);
    });

    it('au milieu d’une prise enregistrée à 80 %, reprend au moment qui correspond', async () => {
      store.addTrack(take(30, 20, 0.8));
      store.setPlaybackRate(0.8);
      await engine.seek(38);
      await engine.play();
      // 8 s du morceau à 80 % = 10 s de la prise.
      expect(takeSources()[0].start.mock.calls[0][1]).toBeCloseTo(10);
    });

    it('en boucle, la prise est reprogrammée à chaque tour, au moment où la lecture revient à A', async () => {
      store.addTrack(take(22));
      store.setLoop(20, 30, 200);
      await engine.seek(20);
      await engine.play();
      const [first] = takeSources();
      expect(first.start).toHaveBeenCalledWith(when + 2, 0);
      expect(first.stop).toHaveBeenCalledWith(when + 10);

      // Juste avant la fin du premier tour : le tour suivant est programmé à l'avance.
      context.currentTime = when + 10 - LOOP_LOOKAHEAD / 2;
      vi.advanceTimersByTime(50);
      const second = takeSources()[1];
      expect(second.start).toHaveBeenCalledWith(when + 12, 0);
      expect(second.stop).toHaveBeenCalledWith(when + 20);
    });

    it('changer de vitesse pendant la lecture relance la prise au bon endroit', async () => {
      store.addTrack(take(30));
      await engine.play();
      const before = takeSources().length;
      store.setPlaybackRate(0.9);
      TestBed.tick();
      await vi.waitFor(() => expect(takeSources().length).toBeGreaterThan(before));
      expect(takeSources()[0].stop).toHaveBeenCalled();
    });

    it('pause et stop arrêtent aussi la prise', async () => {
      store.addTrack(take(30));
      await engine.play();
      engine.pause();
      expect(takeSources()[0].stop).toHaveBeenCalled();
    });
  });
});
