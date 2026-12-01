import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { setAudioParam } from '../audio/audio-param';
import { syncEffectRack } from '../audio/effect-rack';
import { StereoAnalyser } from '../audio/stereo-analyser';
import { AudioEffect } from '../models/audio-effect.model';
import { LevelSource, SILENT_LEVELS, StereoLevels } from '../models/audio-levels.model';
import { InputDevice, LIVE_INPUT_ID, LiveInputStatus } from '../models/live-input.model';
import { inputErrorMessage } from '../utils/media-error';
import { AudioContextService } from './audio-context.service';
import { PlaybackEngineService } from './playback-engine.service';
import { StudioStore } from './studio.store';

export const MAX_INPUT_GAIN = 4;
export const MAX_MONITOR_VOLUME = 1.5;

/** Nœuds de l'entrée ouverte. */
interface InputGraph {
  stream: MediaStream;
  source: MediaStreamAudioSourceNode;
  /** Gain d'entrée, qui ramène aussi le signal en mono. */
  gain: GainNode;
  /** Début de la chaîne d'effets, réservé à elle : le vu-mètre se branche sur `gain`. */
  chainInput: GainNode;
  effects: AudioEffect[];
  /** Fin de la chaîne d'effets : ce qu'on écoute et, en B5, ce qu'on enregistre. */
  output: GainNode;
  /** Écoute en direct, vers le bus master. */
  monitor: GainNode;
  monitorTarget: AudioNode | null;
  analyser: StereoAnalyser;
}

/**
 * Entrée live du studio (mission B4) : carte son (guitare branchée sur une
 * interface audio) ou micro.
 *
 * ```text
 * getUserMedia → MediaStreamSource → Gain d'entrée (mono) ─┬─→ EQ → Distorsion → Delay → sortie ─→ Écoute → master
 *                                                          └─→ vu-mètre d'entrée                └─→ (B5 : MediaRecorder)
 * ```
 *
 * - L'entrée est demandée au clic, ce qui déclenche l'autorisation du navigateur ;
 *   un refus ou une absence de carte son donne un message clair.
 * - Le traitement de la voix du navigateur (annulation d'écho, réduction de bruit,
 *   gain automatique) est désactivé : il abîme le son d'un instrument.
 * - Le signal est ramené en mono : une guitare branchée sur l'entrée 1 d'une
 *   interface stéréo s'entendrait sinon dans un seul côté.
 * - La chaîne d'effets est rangée dans `StudioStore` sous `LIVE_INPUT_ID` et
 *   appliquée en direct, comme celle d'une piste.
 * - L'écoute est coupée par défaut : sans casque, le haut-parleur repart dans le
 *   micro (larsen). Elle passe par le bus master, donc par le même `AudioContext`
 *   que la lecture : elle est synchronisée avec le morceau.
 */
@Injectable({ providedIn: 'root' })
export class LiveInputService implements LevelSource {
  private readonly audioContext = inject(AudioContextService);
  private readonly engine = inject(PlaybackEngineService);
  private readonly studio = inject(StudioStore);

  readonly status = signal<LiveInputStatus>('off');
  readonly error = signal('');
  readonly devices = signal<InputDevice[]>([]);
  /** Entrée choisie ; null = entrée par défaut du système. */
  readonly deviceId = signal<string | null>(null);
  /** Vrai pendant qu'on rouvre le flux sur une autre entrée. */
  readonly switching = signal(false);
  readonly monitoring = signal(false);
  readonly monitorVolume = signal(1);
  readonly inputGain = signal(1);
  /** Latence de sortie annoncée par le navigateur, en millisecondes. */
  readonly latencyMs = signal<number | null>(null);
  /**
   * Latence d'entrée (carte son ou micro → navigateur), en secondes, quand le
   * navigateur l'annonce (Chrome : réglage `latency` de la piste du micro). 0 sinon.
   */
  readonly inputLatency = signal(0);
  private readonly chainOutput = signal<AudioNode | null>(null);
  /** Fin de la chaîne d'effets (null si l'entrée est coupée) : la prise « avec effets » de B5 s'y branche. */
  readonly output = this.chainOutput.asReadonly();
  private readonly dryNode = signal<AudioNode | null>(null);
  /** Entrée après le gain, avant les effets : la prise « son brut » de B5 s'y branche. */
  readonly dryOutput = this.dryNode.asReadonly();

  private graph: InputGraph | null = null;
  /** Incrémenté à chaque ouverture ou fermeture : invalide une ouverture encore en attente. */
  private run = 0;
  private listening = false;

  constructor() {
    effect(() => {
      const states = this.studio.trackEffects(LIVE_INPUT_ID);
      untracked(() => {
        if (this.graph) {
          this.graph.effects = syncEffectRack(this.graph.effects, states, this.graph.chainInput, this.graph.output);
        }
      });
    });
    effect(() => {
      const gain = this.inputGain();
      untracked(() => this.graph && setAudioParam(this.graph.gain.gain, gain, this.graph.gain.context));
    });
    effect(() => {
      const volume = this.monitoring() ? this.monitorVolume() : 0;
      untracked(() => this.graph && setAudioParam(this.graph.monitor.gain, volume, this.graph.monitor.context));
    });
    // Le moteur peut recréer son bus master (nouveau contexte) : l'écoute le suit.
    effect(() => {
      const master = this.engine.output();
      untracked(() => {
        if (this.graph && master && master !== this.graph.monitorTarget) {
          this.routeMonitor(this.graph, master);
        }
      });
    });
  }

  /** Ouvre l'entrée choisie (ou celle par défaut). Demande l'autorisation la première fois. */
  async start(deviceId: string | null = this.deviceId()): Promise<void> {
    const run = ++this.run;
    this.release();
    this.error.set('');
    this.status.set('starting');

    const mediaDevices = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
    if (!mediaDevices?.getUserMedia) {
      this.fail('Ce navigateur ne permet pas la capture audio sur cette page (https ou localhost requis).');
      return;
    }

    let context: AudioContext;
    let stream: MediaStream;
    try {
      context = this.audioContext.getOrCreate();
      if (context.state === 'suspended') {
        await context.resume();
      }
      stream = await mediaDevices.getUserMedia({ audio: inputConstraints(deviceId) });
    } catch (error) {
      if (run === this.run) {
        console.error('[LiveInput] Ouverture de l’entrée impossible', error);
        this.fail(inputErrorMessage(error));
      }
      return;
    }
    if (run !== this.run) {
      // Coupée ou relancée pendant la demande d'autorisation : on libère ce flux.
      stopStream(stream);
      return;
    }

    this.graph = this.buildGraph(context, stream);
    const track = stream.getAudioTracks()[0];
    this.deviceId.set(track?.getSettings?.().deviceId ?? deviceId);
    if (track) {
      track.onended = () => {
        if (this.graph?.stream === stream) {
          this.stop();
          this.status.set('error');
          this.error.set('L’entrée audio a été débranchée ou coupée par le système.');
        }
      };
    }
    this.latencyMs.set(outputLatencyMs(context));
    this.inputLatency.set(trackLatency(track));
    this.status.set('on');
    this.listenForDeviceChanges(mediaDevices);
    await this.refreshDevices();
  }

  /** Coupe l'entrée et libère le micro (le voyant du navigateur s'éteint). */
  stop(): void {
    this.run++;
    this.release();
    this.error.set('');
    this.status.set('off');
  }

  /** Change d'entrée ; si l'entrée est ouverte, elle est rouverte sur la nouvelle. */
  async selectDevice(deviceId: string): Promise<void> {
    this.deviceId.set(deviceId);
    if (this.status() === 'on' || this.status() === 'starting') {
      this.switching.set(true);
      try {
        await this.start(deviceId);
      } finally {
        this.switching.set(false);
      }
    }
  }

  toggleMonitoring(): void {
    this.monitoring.update((on) => !on);
  }

  setInputGain(value: number): void {
    this.inputGain.set(Math.min(MAX_INPUT_GAIN, Math.max(0, value)));
  }

  setMonitorVolume(value: number): void {
    this.monitorVolume.set(Math.min(MAX_MONITOR_VOLUME, Math.max(0, value)));
  }

  /** Niveau de l'entrée, après le gain d'entrée et avant les effets : pour régler le gain. */
  readLevels(): StereoLevels {
    return this.graph?.analyser.readLevels() ?? SILENT_LEVELS;
  }

  /** Liste les entrées audio. Les noms ne sont donnés par le navigateur qu'après l'autorisation. */
  async refreshDevices(): Promise<void> {
    const mediaDevices = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
    if (!mediaDevices?.enumerateDevices) {
      return;
    }
    try {
      const all = await mediaDevices.enumerateDevices();
      const inputs = all.filter((device) => device.kind === 'audioinput');
      this.devices.set(
        inputs.map((device, index) => ({ id: device.deviceId, label: device.label || `Entrée ${index + 1}` })),
      );
    } catch (error) {
      console.warn('[LiveInput] Liste des entrées indisponible', error);
    }
  }

  private buildGraph(context: AudioContext, stream: MediaStream): InputGraph {
    const source = context.createMediaStreamSource(stream);
    const gain = context.createGain();
    gain.channelCount = 1;
    gain.channelCountMode = 'explicit';
    gain.channelInterpretation = 'speakers';
    gain.gain.value = this.inputGain();
    source.connect(gain);
    // Nœud réservé à la chaîne : la rebrancher débranche toutes ses sorties.
    const chainInput = context.createGain();
    gain.connect(chainInput);

    const output = context.createGain();
    const monitor = context.createGain();
    monitor.gain.value = this.monitoring() ? this.monitorVolume() : 0;
    output.connect(monitor);

    const analyser = new StereoAnalyser(context);
    analyser.attach(gain);

    const graph: InputGraph = {
      stream,
      source,
      gain,
      chainInput,
      effects: [],
      output,
      monitor,
      monitorTarget: null,
      analyser,
    };
    graph.effects = syncEffectRack([], this.studio.trackEffects(LIVE_INPUT_ID), chainInput, output);
    this.routeMonitor(graph, this.engine.masterBus());
    this.chainOutput.set(output);
    this.dryNode.set(gain);
    return graph;
  }

  private routeMonitor(graph: InputGraph, target: AudioNode): void {
    if (graph.monitorTarget) {
      graph.monitor.disconnect();
    }
    graph.monitor.connect(target);
    graph.monitorTarget = target;
  }

  /** Débranche tous les nœuds et arrête le flux du micro. */
  private release(): void {
    const graph = this.graph;
    if (!graph) {
      return;
    }
    this.graph = null;
    this.chainOutput.set(null);
    this.dryNode.set(null);
    stopStream(graph.stream);
    graph.analyser.dispose();
    graph.source.disconnect();
    graph.gain.disconnect();
    graph.chainInput.disconnect();
    for (const effect of graph.effects) {
      effect.dispose();
    }
    graph.output.disconnect();
    graph.monitor.disconnect();
  }

  private fail(message: string): void {
    this.status.set('error');
    this.error.set(message);
  }

  /** Une carte son branchée ou débranchée met la liste à jour. */
  private listenForDeviceChanges(mediaDevices: MediaDevices): void {
    if (this.listening || typeof mediaDevices.addEventListener !== 'function') {
      return;
    }
    this.listening = true;
    mediaDevices.addEventListener('devicechange', () => void this.refreshDevices());
  }
}

/**
 * Contraintes de capture : l'entrée choisie si elle existe, et aucun traitement
 * de la voix (pensé pour les appels, il écrase le son d'un instrument).
 */
export function inputConstraints(deviceId: string | null): MediaTrackConstraints {
  return {
    ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  };
}

function stopStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    track.onended = null;
    track.stop();
  }
}

/** Latence de sortie annoncée par le contexte (traitement + périphérique), en ms. */
function outputLatencyMs(context: AudioContext): number | null {
  const total = (context.baseLatency ?? 0) + (context.outputLatency ?? 0);
  return total > 0 ? Math.round(total * 1000) : null;
}

/** Latence annoncée par le navigateur pour une piste d'entrée, en secondes (0 si inconnue). */
export function trackLatency(track: MediaStreamTrack | undefined): number {
  const latency = (track?.getSettings?.() as { latency?: unknown } | undefined)?.latency;
  return typeof latency === 'number' && Number.isFinite(latency) && latency > 0 && latency < 1 ? latency : 0;
}
