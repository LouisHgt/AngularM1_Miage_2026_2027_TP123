import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { trackPan, trackVolume } from '../models/mixer-state.model';
import { StudioTrack } from '../models/studio-track.model';
import { audibleTrackIds, sameIds } from '../utils/audible-tracks';
import { AudioContextService } from './audio-context.service';
import { StudioStore } from './studio.store';

/**
 * Délai entre la création des sources et leur départ commun, en secondes.
 * Il laisse le temps de créer toutes les sources avant l'instant `when`.
 */
export const START_DELAY = 0.05;
const POSITION_REFRESH_MS = 50;
/** Constante de temps des changements de volume : assez courte pour être immédiate, sans clic audible. */
const PARAM_SMOOTHING = 0.015;

/** Réglages appliqués au canal d'une piste : `gain` vaut 0 si la piste est coupée. */
export interface ChannelSettings {
  gain: number;
  pan: number;
}

/** Nœuds propres à une piste : son volume puis sa balance. */
interface Channel {
  gain: GainNode;
  panner: StereoPannerNode;
}

function sameSettings(a: Map<string, ChannelSettings>, b: Map<string, ChannelSettings>): boolean {
  return (
    a.size === b.size &&
    [...a].every(([id, settings]) => b.get(id)?.gain === settings.gain && b.get(id)?.pan === settings.pan)
  );
}

/** Change un paramètre audio en douceur : un saut brutal de gain s'entend comme un clic. */
function setParam(param: AudioParam, value: number, context: BaseAudioContext): void {
  if (param.value === value) {
    return;
  }
  if (typeof param.setTargetAtTime === 'function') {
    param.setTargetAtTime(value, context.currentTime, PARAM_SMOOTHING);
  } else {
    param.value = value;
  }
}

/**
 * Moteur de lecture du studio (mission A1) : joue toutes les pistes du
 * `StudioStore` en même temps, sur l'horloge commune de l'`AudioContext`.
 *
 * Une `AudioBufferSourceNode` ne peut démarrer qu'une fois : pause, déplacement
 * et changement de pistes recréent donc toutes les sources à la bonne position.
 * L'état du transport (lecture, position) est rangé dans `StudioStore.mixer`.
 *
 * Graphe d'une piste (missions A1 et A2) :
 * `AudioBufferSourceNode → GainNode (volume) → StereoPannerNode (balance) → master → sortie`.
 * Mute, solo, volume et balance changent les paramètres de ces nœuds en direct,
 * sans relancer la lecture. Une piste coupée ou hors solo a un gain de 0.
 */
@Injectable({ providedIn: 'root' })
export class PlaybackEngineService {
  private readonly audioContext = inject(AudioContextService);
  private readonly studio = inject(StudioStore);

  private sources: AudioBufferSourceNode[] = [];
  /** Canal (gain et balance) de chaque piste en cours de lecture. */
  private channels = new Map<string, Channel>();
  /** Vrai si le studio contenait déjà des stems au dernier changement de pistes. */
  private hadStems = false;
  private playingTracks: StudioTrack[] = [];
  private master: GainNode | null = null;
  /** Instant (horloge du contexte) où la lecture était à `startOffset`. */
  private startedAt = 0;
  private startOffset = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Incrémenté à chaque arrêt : invalide un démarrage encore en attente. */
  private run = 0;

  readonly isPlaying = computed(() => this.studio.mixer().isPlaying);
  /** Position de lecture en secondes. */
  readonly position = computed(() => this.studio.mixer().position);
  /** Durée de la piste la plus longue, en secondes. */
  readonly duration = computed(() =>
    this.studio.tracks().reduce((longest, track) => Math.max(longest, track.buffer.duration || 0), 0),
  );
  readonly error = signal('');
  /** Pistes à entendre ; ne change pas à chaque rafraîchissement de la position. */
  readonly audibleIds = computed(
    () => {
      const mixer = this.studio.mixer();
      return audibleTrackIds(this.studio.tracks(), mixer);
    },
    { equal: sameIds },
  );
  /** Gain et balance de chaque piste, recalculés seulement quand un réglage change. */
  readonly channelSettings = computed(
    () => {
      const mixer = this.studio.mixer();
      const audible = this.audibleIds();
      return new Map(
        this.studio.tracks().map((track): [string, ChannelSettings] => [
          track.id,
          {
            gain: audible.has(track.id) ? trackVolume(mixer, track.id) : 0,
            pan: trackPan(mixer, track.id),
          },
        ]),
      );
    },
    { equal: sameSettings },
  );
  private readonly masterVolume = computed(() => this.studio.mixer().masterVolume);

  constructor() {
    // Les stems (B1) et les prises (B5) arrivent pendant que le morceau peut être en lecture.
    effect(() => {
      const tracks = this.studio.tracks();
      untracked(() => this.onTracksChanged(tracks));
    });
    // Mute, solo, volume et balance s'appliquent tout de suite, pendant la lecture.
    effect(() => {
      const settings = this.channelSettings();
      untracked(() => this.applyChannelSettings(settings));
    });
    effect(() => {
      const volume = this.masterVolume();
      untracked(() => {
        if (this.master) {
          setParam(this.master.gain, volume, this.master.context);
        }
      });
    });
  }

  async play(): Promise<void> {
    if (this.isPlaying() || this.studio.tracks().length === 0) {
      return;
    }
    const position = this.position() >= this.duration() ? 0 : this.position();
    await this.startAt(position);
  }

  pause(): void {
    if (!this.isPlaying()) {
      return;
    }
    const position = Math.min(this.elapsed(), this.duration());
    this.halt();
    this.studio.updateMixer({ isPlaying: false, position });
  }

  async togglePlay(): Promise<void> {
    if (this.isPlaying()) {
      this.pause();
    } else {
      await this.play();
    }
  }

  /** Arrête la lecture et revient au début. */
  stop(): void {
    this.halt();
    this.studio.updateMixer({ isPlaying: false, position: 0 });
  }

  /** Déplace la lecture à `seconds`, en continuant à jouer si la lecture était en cours. */
  async seek(seconds: number): Promise<void> {
    const position = Math.min(Math.max(0, seconds), this.duration());
    if (this.isPlaying()) {
      await this.startAt(position);
    } else {
      this.studio.updateMixer({ position });
    }
  }

  private async startAt(offset: number): Promise<void> {
    this.halt();
    const run = this.run;
    this.error.set('');
    try {
      const context = this.audioContext.getOrCreate();
      if (context.state === 'suspended') {
        await context.resume();
      }
      if (run !== this.run) {
        return; // Pause ou stop demandé pendant la reprise du contexte.
      }
      const master = this.masterFor(context);
      const tracks = this.studio.tracks();
      const settings = this.channelSettings();
      // Même instant de départ et même offset pour toutes les pistes : elles restent synchronisées.
      const when = context.currentTime + START_DELAY;
      this.sources = tracks
        .filter((track) => offset < track.buffer.duration)
        .map((track) => {
          const channel = this.createChannel(context, master, settings.get(track.id));
          this.channels.set(track.id, channel);
          const source = context.createBufferSource();
          source.buffer = track.buffer;
          source.connect(channel.gain);
          source.start(when, offset);
          return source;
        });
      this.playingTracks = tracks;
      this.startedAt = when;
      this.startOffset = offset;
      this.studio.updateMixer({ isPlaying: true, position: offset });
      this.timer = setInterval(() => this.tick(), POSITION_REFRESH_MS);
    } catch (error) {
      this.halt();
      this.studio.updateMixer({ isPlaying: false });
      this.error.set(error instanceof Error ? error.message : 'La lecture a échoué.');
    }
  }

  private tick(): void {
    const position = this.elapsed();
    if (position >= this.duration()) {
      this.stop();
      return;
    }
    this.studio.updateMixer({ position });
  }

  /** Position calculée depuis l'horloge audio, plus précise qu'un compteur de minuteur. */
  private elapsed(): number {
    const context = this.audioContext.getOrCreate();
    return this.startOffset + Math.max(0, context.currentTime - this.startedAt);
  }

  private onTracksChanged(tracks: StudioTrack[]): void {
    this.muteOriginalWhenStemsArrive(tracks);
    if (tracks.length === 0) {
      this.halt();
      return;
    }
    if (this.isPlaying()) {
      const changed =
        tracks.length !== this.playingTracks.length ||
        tracks.some((track, index) => track !== this.playingTracks[index]);
      if (changed) {
        void this.startAt(Math.min(this.elapsed(), this.duration()));
      }
      return;
    }
    if (this.position() > this.duration()) {
      this.studio.updateMixer({ position: this.duration() });
    }
  }

  /**
   * Les stems additionnés redonnent le morceau : jouer aussi l'original doublerait
   * le son. À l'arrivée des premiers stems, l'original est donc coupé (mute) ;
   * il peut être réactivé ensuite (boutons M/S de la mission A2).
   */
  private muteOriginalWhenStemsArrive(tracks: StudioTrack[]): void {
    const hasStems = tracks.some((track) => track.kind === 'stem');
    if (hasStems && !this.hadStems) {
      const originals = tracks.filter((track) => track.kind === 'original').map((track) => track.id);
      const muted = this.studio.mixer().mutedTrackIds;
      this.studio.updateMixer({ mutedTrackIds: [...new Set([...muted, ...originals])] });
    }
    this.hadStems = hasStems;
  }

  private createChannel(context: AudioContext, master: GainNode, settings?: ChannelSettings): Channel {
    const gain = context.createGain();
    gain.gain.value = settings?.gain ?? 1;
    const panner = context.createStereoPanner();
    panner.pan.value = settings?.pan ?? 0;
    gain.connect(panner);
    panner.connect(master);
    return { gain, panner };
  }

  private applyChannelSettings(settings: Map<string, ChannelSettings>): void {
    for (const [trackId, channel] of this.channels) {
      const target = settings.get(trackId);
      if (target) {
        setParam(channel.gain.gain, target.gain, channel.gain.context);
        setParam(channel.panner.pan, target.pan, channel.panner.context);
      }
    }
  }

  /** Bus de sortie commun à toutes les pistes, réglé par le volume général. */
  private masterFor(context: AudioContext): GainNode {
    if (!this.master || this.master.context !== context) {
      this.master = context.createGain();
      this.master.connect(context.destination);
    }
    this.master.gain.value = this.studio.mixer().masterVolume;
    return this.master;
  }

  /** Coupe les sources et le minuteur sans modifier l'état du transport. */
  private halt(): void {
    this.run++;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    for (const source of this.sources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // La source n'avait pas encore démarré ou était déjà arrêtée.
      }
      source.disconnect();
    }
    this.sources = [];
    for (const channel of this.channels.values()) {
      channel.gain.disconnect();
      channel.panner.disconnect();
    }
    this.channels.clear();
    this.playingTracks = [];
  }
}
