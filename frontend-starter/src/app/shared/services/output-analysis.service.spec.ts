import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SILENT_LEVELS } from '../models/audio-levels.model';
import { OutputAnalysisService } from './output-analysis.service';
import { PlaybackEngineService } from './playback-engine.service';

/** Faux bus master : un contexte qui crée des nœuds d'analyse minimalistes. */
function fakeMaster() {
  const created = { gains: 0, analysers: 0 };
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
  const context = {
    sampleRate: 44100,
    created,
    createGain: () => {
      created.gains++;
      return { ...node(), channelCount: 1, channelCountMode: 'max', channelInterpretation: 'speakers' };
    },
    createChannelSplitter: () => node(),
    createAnalyser: () => {
      created.analysers++;
      return {
        ...node(),
        fftSize: 2048,
        frequencyBinCount: 1024,
        getFloatTimeDomainData: (target: Float32Array) => target.fill(1),
        getByteFrequencyData: (target: Uint8Array) => target.fill(255),
      };
    },
  };
  return { context, ...node() };
}

describe('OutputAnalysisService', () => {
  const output = signal<unknown>(null);
  let service: OutputAnalysisService;

  beforeEach(() => {
    output.set(null);
    TestBed.configureTestingModule({
      providers: [{ provide: PlaybackEngineService, useValue: { output } }],
    });
    service = TestBed.inject(OutputAnalysisService);
  });

  it('reste au repos tant que le moteur n’a pas de bus master (avant la première lecture)', () => {
    expect(service.readLevels()).toBe(SILENT_LEVELS);
    expect(service.readSpectrum(4)).toEqual([0, 0, 0, 0]);
  });

  it('écoute le bus master dès qu’il existe', () => {
    const master = fakeMaster();
    output.set(master);

    const levels = service.readLevels();
    expect(master.connect).toHaveBeenCalledTimes(1);
    expect(levels.left.peak).toBe(0);
    expect(levels.right.peak).toBe(0);
    expect(service.readSpectrum(4)).toEqual([1, 1, 1, 1]);
  });

  it('crée l’analyseur une seule fois pour un même bus', () => {
    const master = fakeMaster();
    output.set(master);
    service.readLevels();
    service.readLevels();
    service.readSpectrum(8);
    expect(master.context.created.analysers).toBe(3);
    expect(master.connect).toHaveBeenCalledTimes(1);
  });

  it('suit un nouveau bus master et libère l’ancien', () => {
    const first = fakeMaster();
    const second = fakeMaster();
    output.set(first);
    service.readLevels();

    output.set(second);
    service.readLevels();
    expect(first.disconnect).toHaveBeenCalled();
    expect(second.connect).toHaveBeenCalledTimes(1);

    output.set(null);
    expect(service.readLevels()).toBe(SILENT_LEVELS);
    expect(second.disconnect).toHaveBeenCalled();
  });
});
