import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MilkdropVisualizer, VISUALIZER_LOADER, VisualizerLibrary, WEBGL2_SUPPORT } from '../audio/visualizer';
import { AudioContextService } from './audio-context.service';
import { LiveInputService } from './live-input.service';
import { AUTO_CYCLE_MS, MusicVisualizerService, PRESET_BLEND_SECONDS, SETTLE_MS } from './music-visualizer.service';
import { PlaybackEngineService } from './playback-engine.service';

function fakeVisualizer() {
  return {
    connectAudio: vi.fn(),
    disconnectAudio: vi.fn(),
    loadPreset: vi.fn(),
    setRendererSize: vi.fn(),
    render: vi.fn(),
  } satisfies MilkdropVisualizer;
}

describe('MusicVisualizerService', () => {
  let service: MusicVisualizerService;
  let output: ReturnType<typeof signal<AudioNode | null>>;
  let isPlaying: ReturnType<typeof signal<boolean>>;
  let liveStatus: ReturnType<typeof signal<string>>;
  let monitoring: ReturnType<typeof signal<boolean>>;
  let visualizer: ReturnType<typeof fakeVisualizer>;
  let library: VisualizerLibrary;
  let load: ReturnType<typeof vi.fn>;
  let webgl2: boolean;
  let frames: ((now: number) => void)[];
  const presets = { Aurore: { id: 'a' }, Braise: { id: 'b' }, Cristal: { id: 'c' } };
  const context = { sampleRate: 48000 } as unknown as AudioContext;

  /** Joue l'image suivante : tous les rappels en attente (Angular en demande aussi). */
  const nextFrame = (now: number) => frames.splice(0).forEach((step) => step(now));
  const canvas = () => {
    const element = document.createElement('canvas');
    Object.defineProperty(element, 'clientWidth', { value: 400, configurable: true });
    Object.defineProperty(element, 'clientHeight', { value: 200 });
    return element;
  };

  beforeEach(() => {
    localStorage.clear();
    frames = [];
    vi.stubGlobal('requestAnimationFrame', vi.fn((step: (now: number) => void) => frames.push(step)));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('devicePixelRatio', 1);
    output = signal<AudioNode | null>(null);
    isPlaying = signal(false);
    liveStatus = signal('off');
    monitoring = signal(false);
    visualizer = fakeVisualizer();
    library = { create: vi.fn(() => visualizer), presets };
    load = vi.fn(async () => library);
    webgl2 = true;

    TestBed.configureTestingModule({
      providers: [
        { provide: PlaybackEngineService, useValue: { output, isPlaying } },
        { provide: LiveInputService, useValue: { status: liveStatus, monitoring } },
        { provide: AudioContextService, useValue: { getOrCreate: () => context } },
        { provide: VISUALIZER_LOADER, useValue: load },
        { provide: WEBGL2_SUPPORT, useValue: () => webgl2 },
      ],
    });
    service = TestBed.inject(MusicVisualizerService);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('est coupé par défaut, et retient le choix de l’utilisateur', () => {
    expect(service.enabled()).toBe(false);
    service.toggle();
    expect(service.enabled()).toBe(true);
    expect(localStorage.getItem('webjam.visualizer')).toBe('on');
    service.toggle();
    expect(localStorage.getItem('webjam.visualizer')).toBe('off');
  });

  it('ne charge la bibliothèque qu’au premier affichage, une seule fois', async () => {
    expect(load).not.toHaveBeenCalled();
    await service.attach(canvas());
    service.detach();
    await service.attach(canvas());
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('crée le visuel à la taille du canvas et charge le premier preset sans fondu', async () => {
    const element = canvas();
    await service.attach(element);
    expect(library.create).toHaveBeenCalledWith(context, element, 400, 200);
    expect(visualizer.loadPreset).toHaveBeenCalledWith(presets.Aurore, 0);
    expect(service.status()).toBe('on');
    expect(service.presetNames()).toEqual(['Aurore', 'Braise', 'Cristal']);
    expect(service.presetName()).toBe('Aurore');
  });

  it('dessine à chaque image et suit la taille du canvas', async () => {
    const element = canvas();
    await service.attach(element);
    nextFrame(16);
    expect(visualizer.render).toHaveBeenCalledTimes(1);
    expect(visualizer.setRendererSize).not.toHaveBeenCalled();

    Object.defineProperty(element, 'clientWidth', { value: 600 });
    nextFrame(32);
    expect(visualizer.setRendererSize).toHaveBeenCalledWith(600, 200);
    expect(element.width).toBe(600);
  });

  it('écoute le bus master, y compris quand il apparaît ou change après coup', async () => {
    await service.attach(canvas());
    TestBed.tick();
    expect(visualizer.connectAudio).not.toHaveBeenCalled();

    const master = { id: 'master' } as unknown as AudioNode;
    output.set(master);
    TestBed.tick();
    expect(visualizer.connectAudio).toHaveBeenCalledWith(master);

    const other = { id: 'master-2' } as unknown as AudioNode;
    output.set(other);
    TestBed.tick();
    expect(visualizer.disconnectAudio).toHaveBeenCalledWith(master);
    expect(visualizer.connectAudio).toHaveBeenLastCalledWith(other);
  });

  it('passe d’un preset à l’autre avec un fondu, en bouclant', async () => {
    await service.attach(canvas());
    service.next();
    expect(service.presetName()).toBe('Braise');
    expect(visualizer.loadPreset).toHaveBeenLastCalledWith(presets.Braise, PRESET_BLEND_SECONDS);
    service.previous();
    service.previous();
    expect(service.presetName()).toBe('Cristal');
  });

  it('change de preset tout seul pendant la lecture seulement', async () => {
    isPlaying.set(true);
    await service.attach(canvas());
    nextFrame(1000);
    nextFrame(1000 + AUTO_CYCLE_MS);
    expect(service.presetName()).toBe('Braise');

    service.toggleAutoCycle();
    nextFrame(1000 + 3 * AUTO_CYCLE_MS);
    expect(service.presetName()).toBe('Braise');
  });

  it('le temps passé en pause ne compte pas pour le changement automatique', async () => {
    isPlaying.set(true);
    await service.attach(canvas());
    nextFrame(1000);
    nextFrame(1000 + AUTO_CYCLE_MS / 2);
    isPlaying.set(false);
    nextFrame(1000 + 5 * AUTO_CYCLE_MS); // longue pause
    expect(service.presetName()).toBe('Aurore');

    isPlaying.set(true);
    nextFrame(1000 + 5 * AUTO_CYCLE_MS + 16);
    expect(service.presetName()).toBe('Aurore'); // il restait la moitié du délai
    nextFrame(1000 + 5 * AUTO_CYCLE_MS + AUTO_CYCLE_MS / 2 + 16);
    expect(service.presetName()).toBe('Braise');
  });

  it('se fige quand le son est en pause, et repart avec la lecture', async () => {
    isPlaying.set(true);
    await service.attach(canvas());
    nextFrame(1000);
    nextFrame(1016);
    expect(visualizer.render).toHaveBeenCalledTimes(2);

    isPlaying.set(false);
    nextFrame(1032);
    nextFrame(5000);
    expect(visualizer.render).toHaveBeenCalledTimes(2); // dernière image gardée

    isPlaying.set(true);
    nextFrame(5016);
    expect(visualizer.render).toHaveBeenCalledTimes(3);
  });

  it('ouvert à l’arrêt, dessine le temps de s’installer puis se fige', async () => {
    await service.attach(canvas());
    nextFrame(1000);
    nextFrame(1000 + SETTLE_MS / 2);
    expect(visualizer.render).toHaveBeenCalledTimes(2);
    nextFrame(1000 + SETTLE_MS + 16);
    nextFrame(1000 + SETTLE_MS + 500);
    expect(visualizer.render).toHaveBeenCalledTimes(2);
  });

  it('à l’arrêt, changer de visuel le montre le temps du fondu', async () => {
    await service.attach(canvas());
    nextFrame(1000);
    nextFrame(1000 + SETTLE_MS + 16); // figé
    const before = visualizer.render.mock.calls.length;
    service.next();
    nextFrame(10_000);
    nextFrame(10_000 + PRESET_BLEND_SECONDS * 1000);
    expect(visualizer.render.mock.calls.length).toBe(before + 2);
    nextFrame(10_000 + PRESET_BLEND_SECONDS * 1000 + 1000);
    expect(visualizer.render.mock.calls.length).toBe(before + 2);
  });

  it('l’écoute de l’entrée live compte comme du son', async () => {
    await service.attach(canvas());
    nextFrame(1000);
    nextFrame(1000 + SETTLE_MS + 16);
    const before = visualizer.render.mock.calls.length;
    liveStatus.set('on');
    nextFrame(4000);
    expect(visualizer.render.mock.calls.length).toBe(before); // entrée ouverte mais pas écoutée
    monitoring.set(true);
    nextFrame(4016);
    expect(visualizer.render.mock.calls.length).toBe(before + 1);
  });

  it('reprendre le canvas arrête l’animation et débranche le son', async () => {
    const master = { id: 'master' } as unknown as AudioNode;
    output.set(master);
    await service.attach(canvas());
    TestBed.tick();
    service.detach();
    expect(cancelAnimationFrame).toHaveBeenCalled();
    expect(visualizer.disconnectAudio).toHaveBeenCalledWith(master);
    expect(service.status()).toBe('off');
  });

  it('un canvas repris pendant le chargement n’est jamais utilisé', async () => {
    let finish: (value: VisualizerLibrary) => void = () => undefined;
    load.mockImplementationOnce(() => new Promise<VisualizerLibrary>((resolve) => (finish = resolve)));
    const attaching = service.attach(canvas());
    expect(service.status()).toBe('loading');
    service.detach();
    finish(library);
    await attaching;
    expect(library.create).not.toHaveBeenCalled();
    expect(service.status()).toBe('off');
  });

  it('met en plein écran l’élément qui contient le canvas, et suit son état', async () => {
    const host = document.createElement('div');
    const element = canvas();
    host.append(element);
    const request = vi.fn(async () => undefined);
    host.requestFullscreen = request;
    await service.attach(element);

    service.toggleFullscreen();
    expect(request).toHaveBeenCalled();

    Object.defineProperty(document, 'fullscreenElement', { value: host, configurable: true });
    service.syncFullscreen();
    expect(service.fullscreen()).toBe(true);

    Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true });
    service.syncFullscreen();
    expect(service.fullscreen()).toBe(false);
  });

  it('sans WebGL 2, explique pourquoi le visuel est indisponible', async () => {
    webgl2 = false;
    await service.attach(canvas());
    expect(load).not.toHaveBeenCalled();
    expect(service.status()).toBe('unsupported');
    expect(service.error()).toContain('WebGL 2');
  });

  it('un échec de chargement donne un message, sans casser le studio', async () => {
    load.mockRejectedValueOnce(new Error('réseau'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await service.attach(canvas());
    expect(service.status()).toBe('error');
    expect(service.error()).toContain('pas pu démarrer');
  });
});
