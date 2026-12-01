import { StereoLevels } from '../models/audio-levels.model';
import { measureChannel } from '../utils/audio-levels';
import { logBands } from '../utils/spectrum-bands';

/** Fenêtre des vu-mètres : 2048 échantillons ≈ 46 ms à 44,1 kHz, la durée d'une image et demie. */
export const METER_FFT_SIZE = 2048;
/** FFT du spectre : 4096 points ≈ 10,8 Hz par bin, assez fin pour séparer les graves. */
export const SPECTRUM_FFT_SIZE = 4096;
/** Lissage entre deux lectures du spectre (0 = aucun, 1 = figé). */
export const SPECTRUM_SMOOTHING = 0.75;
/** Plage de dB ramenée sur 0 → 255 par `getByteFrequencyData`. */
export const SPECTRUM_MIN_DB = -90;
export const SPECTRUM_MAX_DB = -10;

/**
 * Prise d'écoute stéréo sur un point du graphe audio (mission B3).
 *
 * ```text
 * source ─┬─→ (suite du graphe, inchangée)
 *         └─→ entrée (GainNode, 2 canaux) ─┬─→ ChannelSplitter ─┬─ 0 → AnalyserNode gauche
 *                                          │                    └─ 1 → AnalyserNode droite
 *                                          └─→ AnalyserNode spectre
 * ```
 *
 * Les `AnalyserNode` ne modifient pas le son et n'ont pas besoin d'être reliés aux
 * haut-parleurs : ils gardent la dernière fenêtre d'échantillons, qu'on lit à chaque
 * image. L'entrée force deux canaux (`speakers`) : une source mono, comme un micro
 * en B4, s'affiche alors sur les deux vu-mètres au lieu de laisser la droite vide.
 */
export class StereoAnalyser {
  readonly input: GainNode;
  private readonly splitter: ChannelSplitterNode;
  private readonly left: AnalyserNode;
  private readonly right: AnalyserNode;
  private readonly spectrum: AnalyserNode;
  private readonly leftSamples: Float32Array<ArrayBuffer>;
  private readonly rightSamples: Float32Array<ArrayBuffer>;
  private readonly spectrumBins: Uint8Array<ArrayBuffer>;
  private source: AudioNode | null = null;

  constructor(private readonly context: BaseAudioContext) {
    this.input = context.createGain();
    this.input.channelCount = 2;
    this.input.channelCountMode = 'explicit';
    this.input.channelInterpretation = 'speakers';

    this.splitter = context.createChannelSplitter(2);
    this.left = meterAnalyser(context);
    this.right = meterAnalyser(context);
    this.spectrum = context.createAnalyser();
    this.spectrum.fftSize = SPECTRUM_FFT_SIZE;
    this.spectrum.smoothingTimeConstant = SPECTRUM_SMOOTHING;
    this.spectrum.minDecibels = SPECTRUM_MIN_DB;
    this.spectrum.maxDecibels = SPECTRUM_MAX_DB;

    this.input.connect(this.splitter);
    this.splitter.connect(this.left, 0);
    this.splitter.connect(this.right, 1);
    this.input.connect(this.spectrum);

    this.leftSamples = new Float32Array(this.left.fftSize);
    this.rightSamples = new Float32Array(this.right.fftSize);
    this.spectrumBins = new Uint8Array(this.spectrum.frequencyBinCount);
  }

  /** Écoute `source`, à la place de la source précédente. */
  attach(source: AudioNode): void {
    if (this.source === source) {
      return;
    }
    this.detach();
    source.connect(this.input);
    this.source = source;
  }

  detach(): void {
    if (!this.source) {
      return;
    }
    try {
      this.source.disconnect(this.input);
    } catch {
      // La source n'était déjà plus reliée (graphe recréé ailleurs).
    }
    this.source = null;
  }

  readLevels(): StereoLevels {
    this.left.getFloatTimeDomainData(this.leftSamples);
    this.right.getFloatTimeDomainData(this.rightSamples);
    return { left: measureChannel(this.leftSamples), right: measureChannel(this.rightSamples) };
  }

  readSpectrum(bandCount: number): number[] {
    this.spectrum.getByteFrequencyData(this.spectrumBins);
    return logBands(this.spectrumBins, this.context.sampleRate, bandCount);
  }

  dispose(): void {
    this.detach();
    this.input.disconnect();
    this.splitter.disconnect();
  }
}

function meterAnalyser(context: BaseAudioContext): AnalyserNode {
  const analyser = context.createAnalyser();
  analyser.fftSize = METER_FFT_SIZE;
  // Les vu-mètres lisent les échantillons bruts : le lissage ne concerne que la FFT.
  analyser.smoothingTimeConstant = 0;
  return analyser;
}
