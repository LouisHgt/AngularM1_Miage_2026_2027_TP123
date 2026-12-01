import { signal } from '@angular/core';
import { HttpEvent, HttpEventType, HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { StudioTrack } from '../models/studio-track.model';
import { Track } from '../models/track.model';
import { LiveInputService } from './live-input.service';
import { PlaybackEngineService } from './playback-engine.service';
import { MAX_UPLOAD_BYTES, RecordingService } from './recording.service';
import { StudioStore } from './studio.store';
import { TrackService } from './track.service';

/** Faux MediaRecorder : on déclenche nous-mêmes les données et l'arrêt. */
class FakeRecorder {
  static instances: FakeRecorder[] = [];
  static isTypeSupported = (type: string) => type === 'audio/webm;codecs=opus';
  state: 'inactive' | 'recording' = 'inactive';
  mimeType: string;
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  timeslice: number | undefined;

  constructor(
    readonly stream: MediaStream,
    readonly options: MediaRecorderOptions,
  ) {
    this.mimeType = options.mimeType ?? '';
    FakeRecorder.instances.push(this);
  }

  start(timeslice?: number): void {
    this.state = 'recording';
    this.timeslice = timeslice;
  }

  stop(): void {
    this.state = 'inactive';
    this.onstop?.();
  }

  /** Remet un morceau de fichier, comme le navigateur toutes les 250 ms. */
  emit(bytes: number): void {
    this.ondataavailable?.({ data: new Blob([new Uint8Array(bytes)], { type: this.mimeType }) });
  }
}

/** Faux contexte : la destination d'enregistrement, le décodage et les tampons. */
function fakeContext() {
  const decoded = {
    numberOfChannels: 1,
    length: 300,
    sampleRate: 100,
    duration: 3,
    getChannelData: () => new Float32Array(300).fill(0.5),
  };
  const context = {
    currentTime: 0,
    baseLatency: 0.01,
    outputLatency: 0.04,
    destinationTracks: [] as { stop: ReturnType<typeof vi.fn> }[],
    createMediaStreamDestination: vi.fn(() => {
      const track = { stop: vi.fn() };
      context.destinationTracks.push(track);
      return { stream: { getTracks: () => [track] } };
    }),
    decodeAudioData: vi.fn(async () => decoded),
    createBuffer: (channels: number, length: number, sampleRate: number) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: (index: number) => data[index],
      };
    },
  };
  return context;
}

function fakeNode(context: ReturnType<typeof fakeContext>) {
  return { context, connect: vi.fn(), disconnect: vi.fn() };
}

describe('RecordingService', () => {
  let context: ReturnType<typeof fakeContext>;
  let wet: ReturnType<typeof fakeNode>;
  let dry: ReturnType<typeof fakeNode>;
  let output: ReturnType<typeof signal<unknown>>;
  let dryOutput: ReturnType<typeof signal<unknown>>;
  let isPlaying: ReturnType<typeof signal<boolean>>;
  let inputLatency: ReturnType<typeof signal<number>>;
  let engine: { isPlaying: typeof isPlaying; play: ReturnType<typeof vi.fn>; positionNow: ReturnType<typeof vi.fn> };
  let uploads: Subject<HttpEvent<Track>>;
  let upload: ReturnType<typeof vi.fn>;
  let service: RecordingService;
  let store: StudioStore;

  const recorder = () => FakeRecorder.instances.at(-1)!;
  const takeTrack = (): StudioTrack | undefined => store.tracks().find((track) => track.kind === 'recording');
  /** Laisse les promesses du décodage se terminer. */
  const settle = () => vi.waitFor(() => expect(service.status()).toBe('idle'));

  beforeEach(() => {
    localStorage.clear();
    FakeRecorder.instances = [];
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    context = fakeContext();
    wet = fakeNode(context);
    dry = fakeNode(context);
    output = signal<unknown>(wet);
    dryOutput = signal<unknown>(dry);
    isPlaying = signal(false);
    inputLatency = signal(0);
    engine = {
      isPlaying,
      play: vi.fn(async () => isPlaying.set(true)),
      positionNow: vi.fn(() => 10),
    };
    uploads = new Subject<HttpEvent<Track>>();
    upload = vi.fn(() => uploads);

    TestBed.configureTestingModule({
      providers: [
        { provide: LiveInputService, useValue: { output, dryOutput, inputLatency } },
        { provide: PlaybackEngineService, useValue: engine },
        { provide: TrackService, useValue: { upload } },
      ],
    });
    service = TestBed.inject(RecordingService);
    store = TestBed.inject(StudioStore);
    TestBed.tick();
  });

  afterEach(() => vi.unstubAllGlobals());

  async function recordTake(bytes = 100) {
    await service.start();
    TestBed.tick();
    recorder().emit(bytes);
    service.stop();
    await settle();
  }

  it('sans entrée live ouverte, explique qu’il faut l’activer', async () => {
    output.set(null);
    await service.start();
    expect(service.error()).toContain('Active l’entrée live');
    expect(FakeRecorder.instances).toHaveLength(0);
  });

  it('sans MediaRecorder, le dit clairement', async () => {
    vi.stubGlobal('MediaRecorder', undefined);
    await service.start();
    expect(service.error()).toContain('MediaRecorder');
  });

  it('enregistre la fin de la chaîne d’effets, en WebM/Opus, et lance la lecture', async () => {
    await service.start();
    expect(context.createMediaStreamDestination).toHaveBeenCalled();
    const destination = context.createMediaStreamDestination.mock.results[0].value;
    expect(wet.connect).toHaveBeenCalledWith(destination);
    expect(recorder().options.mimeType).toBe('audio/webm;codecs=opus');
    expect(recorder().timeslice).toBe(250);
    expect(engine.play).toHaveBeenCalled();
    expect(service.status()).toBe('recording');
  });

  it('en « son brut », enregistre l’entrée avant les effets', async () => {
    service.setSource('dry');
    await service.start();
    expect(dry.connect).toHaveBeenCalled();
    expect(wet.connect).not.toHaveBeenCalled();
  });

  it('ne relance pas la lecture si elle tourne déjà', async () => {
    isPlaying.set(true);
    TestBed.tick();
    await service.start();
    expect(engine.play).not.toHaveBeenCalled();
  });

  it('à l’arrêt, ajoute la prise au studio, placée à la position de départ moins la latence', async () => {
    await recordTake();
    const track = takeTrack()!;
    expect(track.name).toBe('Prise 1');
    // La prise reste telle qu'enregistrée (3 s) ; c'est sa position qui la cale sur le morceau.
    expect(track.buffer.duration).toBe(3);
    expect(track.startAt).toBeCloseTo(9.95); // départ à 10 s, latence de 0,05 s
    expect(track.recordedRate).toBe(1);

    const [take] = service.takes();
    expect(take).toMatchObject({ id: track.id, name: 'Prise 1', duration: 3, source: 'wet', save: 'unsaved' });
    expect(take.startAt).toBeCloseTo(9.95);
    expect(take.nudgeMs).toBe(0);
    expect(take.blob.size).toBe(100);
  });

  it('compense aussi la latence d’entrée annoncée par le navigateur', async () => {
    inputLatency.set(0.012);
    await recordTake();
    expect(takeTrack()!.startAt).toBeCloseTo(10 - 0.062);
  });

  it('retient la vitesse du morceau pendant la prise, et convertit la latence en temps du morceau', async () => {
    store.setPlaybackRate(0.5);
    await recordTake();
    const track = takeTrack()!;
    expect(track.recordedRate).toBe(0.5);
    expect(track.startAt).toBeCloseTo(10 - 0.05 * 0.5);
  });

  it('décale une prise à la main, par pas, et le décalage vaut pour les prochaines prises', async () => {
    await recordTake();
    const [take] = service.takes();
    service.nudgeTake(take.id, -10);
    service.nudgeTake(take.id, -10);
    expect(service.takes()[0].nudgeMs).toBe(-20);
    expect(takeTrack()!.startAt).toBeCloseTo(9.95 - 0.02);
    expect(service.calibrationMs()).toBe(-20);
    expect(localStorage.getItem('webjam.takeCalibrationMs')).toBe('-20');

    await recordTake();
    const second = service.takes()[1];
    expect(second.nudgeMs).toBe(-20);
    const track = store.tracks().find((item) => item.id === second.id)!;
    expect(track.startAt).toBeCloseTo(9.95 - 0.02);
  });

  it('remet une prise à sa position calculée', async () => {
    await recordTake();
    const [take] = service.takes();
    service.nudgeTake(take.id, 30);
    service.resetNudge(take.id);
    expect(service.takes()[0].nudgeMs).toBe(0);
    expect(takeTrack()!.startAt).toBeCloseTo(9.95);
    expect(service.calibrationMs()).toBe(0);
  });

  it('borne le décalage manuel à une seconde', async () => {
    await recordTake();
    const [take] = service.takes();
    service.nudgeTake(take.id, 5000);
    expect(service.takes()[0].nudgeMs).toBe(1000);
  });

  it('libère la destination d’enregistrement à la fin de la prise', async () => {
    await recordTake();
    const destination = context.createMediaStreamDestination.mock.results[0].value;
    expect(wet.disconnect).toHaveBeenCalledWith(destination);
    expect(context.destinationTracks[0].stop).toHaveBeenCalled();
  });

  it('numérote les prises', async () => {
    await recordTake();
    await recordTake();
    expect(service.takes().map((take) => take.name)).toEqual(['Prise 1', 'Prise 2']);
  });

  it('Pause ou Stop du transport termine la prise', async () => {
    await service.start();
    TestBed.tick();
    recorder().emit(50);
    isPlaying.set(false);
    TestBed.tick();
    await settle();
    expect(takeTrack()).toBeDefined();
  });

  it('couper l’entrée pendant la prise la termine en gardant ce qui a été enregistré', async () => {
    await service.start();
    TestBed.tick();
    recorder().emit(50);
    output.set(null);
    dryOutput.set(null);
    TestBed.tick();
    await settle();
    expect(service.takes()).toHaveLength(1);
  });

  it('une prise vide ou illisible n’ajoute rien et le dit', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await service.start();
    service.stop();
    await settle();
    expect(takeTrack()).toBeUndefined();
    expect(service.error()).toContain('pas pu être lue');
  });

  it('quitter le studio jette la prise en cours et oublie les prises', async () => {
    await recordTake();
    await service.start();
    TestBed.tick();
    recorder().emit(80);
    service.reset();
    await Promise.resolve();
    expect(service.takes()).toEqual([]);
    expect(service.status()).toBe('idle');
    expect(context.decodeAudioData).toHaveBeenCalledTimes(1);
  });

  it('retirer une prise la retire du studio', async () => {
    await recordTake();
    service.removeTake(service.takes()[0].id);
    expect(takeTrack()).toBeUndefined();
    expect(service.takes()).toEqual([]);
  });

  it('une prise retirée du studio par ailleurs disparaît de la liste', async () => {
    await recordTake();
    store.removeTrack(service.takes()[0].id);
    TestBed.tick();
    expect(service.takes()).toEqual([]);
  });

  it('envoie la prise à la bibliothèque : type simple, nom ASCII, titre lisible, progression', async () => {
    await recordTake();
    const [take] = service.takes();
    service.saveTake(take.id, 'Été indien.mp3');

    const [file, title] = upload.mock.calls[0] as [File, string];
    expect(title).toBe('Été indien — Prise 1');
    expect(file.name).toBe('Ete indien - Prise 1.webm');
    expect(file.type).toBe('audio/webm');
    expect(service.takes()[0].save).toBe('saving');

    uploads.next({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    expect(service.takes()[0].progress).toBe(50);
    uploads.next(new HttpResponse({ status: 201, body: { id: 'piste' } as Track }));
    expect(service.takes()[0].save).toBe('saved');

    // Déjà envoyée : pas de doublon dans la bibliothèque.
    service.saveTake(take.id, 'Été indien.mp3');
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('un échec d’envoi est affiché sur la prise, qu’on peut renvoyer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await recordTake();
    const [take] = service.takes();
    service.saveTake(take.id, 'Morceau');
    uploads.error(new Error('réseau'));
    expect(service.takes()[0].save).toBe('error');
    expect(service.takes()[0].error).not.toBe('');

    uploads = new Subject<HttpEvent<Track>>();
    service.saveTake(take.id, 'Morceau');
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('refuse une prise plus lourde que la limite du backend', async () => {
    await recordTake(10);
    const [take] = service.takes();
    service.takes.set([{ ...take, blob: { size: MAX_UPLOAD_BYTES + 1, type: 'audio/webm' } as Blob }]);
    service.saveTake(take.id, 'Morceau');
    expect(upload).not.toHaveBeenCalled();
    expect(service.takes()[0].error).toContain('25 Mo');
  });
});
