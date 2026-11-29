import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { setAudioParam } from '../audio/audio-param';
import { EFFECT_DEFINITIONS } from '../audio/effect-definitions';
import { AudioEffect, EffectState } from '../models/audio-effect.model';
import { trackPan, trackVolume } from '../models/mixer-state.model';
import { StudioTrack } from '../models/studio-track.model';
import { audibleTrackIds, sameIds } from '../utils/audible-tracks';
import { LoopRegion, loopedPosition, sameLoop } from '../utils/loop-region';
import { AudioContextService } from './audio-context.service';
import { StudioStore } from './studio.store';

/**
 * Délai entre la création des sources et leur départ commun, en secondes.
 * Il laisse le temps de créer toutes les sources avant l'instant `when`.
 */
export const START_DELAY = 0.05;
const POSITION_REFRESH_MS = 50;

/** Réglages appliqués au canal d'une piste : `gain` vaut 0 si la piste est coupée. */
export interface ChannelSettings {
  gain: number;
  pan: number;
}

/** Nœuds propres à une piste : entrée, effets, volume puis balance. */
interface Channel {
  /** Point d'entrée fixe où se branchent les sources successives. */
  input: GainNode;
  effects: AudioEffect[];
  gain: GainNode;
  panner: StereoPannerNode;
}

function sameSettings(a: Map<string, ChannelSettings>, b: Map<string, ChannelSettings>): boolean {
  return (
    a.size === b.size &&
    [...a].every(([id, settings]) => b.get(id)?.gain === settings.gain && b.get(id)?.pan === settings.pan)
  );
}

/**
 * Moteur de lecture du studio (mission A1) : joue toutes les pistes du
 * `StudioStore` en même temps, sur l'horloge commune de l'`AudioContext`.
 *
 * Une `AudioBufferSourceNode` ne peut démarrer qu'une fois : pause, déplacement
 * et changement de pistes recréent donc toutes les sources à la bonne position.
 * L'état du transport (lecture, position) est rangé dans `StudioStore.mixer`.
 *
 * Graphe d'une piste (missions A1, A2 et A3) :
 * `AudioBufferSourceNode → entrée → EQ → autres effets → GainNode (volume)
 *  → StereoPannerNode (balance) → master → sortie`.
 *
 * Le canal d'une piste (entrée, effets, volume, balance) est créé une fois et
 * garde son état pendant les pauses et les déplacements : seules les sources
 * sont recréées. Mute, solo, volume, balance et effets changent en direct, sans
 * relancer la lecture. Une piste coupée ou hors solo a un gain de 0.
 *
 * Boucle A–B (mission A4) : propriétés natives `loop`, `loopStart` et `loopEnd`
 * des sources. Le navigateur revient à A au sample près, sans coupure, et toutes
 * les sources ayant les mêmes A et B restent synchronisées.
 */
@Injectable({ providedIn: 'root' })
export class PlaybackEngineService {
  private readonly audioContext = inject(AudioContextService);
  private readonly studio = inject(StudioStore);

  private sources: AudioBufferSourceNode[] = [];
  /** Canal (effets, gain et balance) de chaque piste déjà jouée. */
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
  /** Boucle appliquée aux sources en cours (null si elles jouent sans boucler). */
  private activeLoop: LoopRegion | null = null;
  /** Dernière boucle demandée déjà prise en compte, pour ne réagir qu'à un vrai changement. */
  private handledLoop: LoopRegion | null = null;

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
  /** Boucle demandée par l'utilisateur, `null` si désactivée. */
  readonly loop = computed(
    () => {
      const { loop, loopEnabled } = this.studio.mixer();
      return loopEnabled ? loop : null;
    },
    { equal: sameLoop },
  );
  /** Chaîne d'effets de chaque piste (EQ par défaut si elle n'a pas été réglée). */
  private readonly trackEffects = computed(() => {
    const all = this.studio.effects();
    return new Map(this.studio.tracks().map((track) => [track.id, all[track.id]] as const));
  });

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
          setAudioParam(this.master.gain, volume, this.master.context);
        }
      });
    });
    // Boucle posée, déplacée, activée ou désactivée pendant la lecture (A4).
    effect(() => {
      const loop = this.loop();
      untracked(() => this.onLoopChanged(loop));
    });
    // Ajout, retrait, ordre et réglages des effets (A3), appliqués en direct.
    effect(() => {
      const effects = this.trackEffects();
      untracked(() => {
        for (const [trackId, channel] of this.channels) {
          this.syncEffects(channel, effects.get(trackId) ?? this.studio.trackEffects(trackId));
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
      this.handledLoop = this.loop();
      const loop = this.loopFor(offset);
      // Même instant de départ et même offset pour toutes les pistes : elles restent synchronisées.
      const when = context.currentTime + START_DELAY;
      this.sources = tracks
        .filter((track) => offset < track.buffer.duration)
        .map((track) => {
          const channel = this.channelFor(context, master, track.id, settings.get(track.id));
          const source = context.createBufferSource();
          source.buffer = track.buffer;
          applyLoop(source, loop);
          source.connect(channel.input);
          source.start(when, offset);
          return source;
        });
      this.playingTracks = tracks;
      this.activeLoop = loop;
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
    if (!this.activeLoop && position >= this.duration()) {
      this.stop();
      return;
    }
    this.studio.updateMixer({ position });
  }

  /** Position calculée depuis l'horloge audio, plus précise qu'un compteur de minuteur. */
  private elapsed(): number {
    const context = this.audioContext.getOrCreate();
    return loopedPosition(this.startOffset + Math.max(0, context.currentTime - this.startedAt), this.activeLoop);
  }

  /**
   * Boucle à appliquer pour une lecture qui part de `offset`. Partir après B joue
   * normalement jusqu'à la fin, comme dans un séquenceur ; partir avant A joue
   * jusqu'à B puis boucle.
   */
  private loopFor(offset: number): LoopRegion | null {
    const loop = this.loop();
    return loop && offset < loop.end ? loop : null;
  }

  private onLoopChanged(loop: LoopRegion | null): void {
    if (sameLoop(loop, this.handledLoop)) {
      return;
    }
    this.handledLoop = loop;
    if (!this.isPlaying()) {
      return;
    }
    const position = this.elapsed();
    if (loop && position >= loop.end) {
      // La boucle vient d'être posée avant la tête de lecture : on va travailler ce passage.
      void this.startAt(loop.start);
      return;
    }
    // Les sources lisent `loop`, `loopStart` et `loopEnd` en direct : pas besoin de les recréer.
    for (const source of this.sources) {
      applyLoop(source, loop);
    }
    // Nouveau point de départ du calcul de position, sauf si les sources n'ont pas encore démarré.
    const now = this.audioContext.getOrCreate().currentTime;
    if (now > this.startedAt) {
      this.startOffset = position;
      this.startedAt = now;
    }
    this.activeLoop = loop;
  }

  private onTracksChanged(tracks: StudioTrack[]): void {
    this.muteOriginalWhenStemsArrive(tracks);
    for (const trackId of [...this.channels.keys()]) {
      if (!tracks.some((track) => track.id === trackId)) {
        this.disposeChannel(trackId);
      }
    }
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

  /** Canal de la piste, créé à sa première lecture puis réutilisé. */
  private channelFor(context: AudioContext, master: GainNode, trackId: string, settings?: ChannelSettings): Channel {
    const existing = this.channels.get(trackId);
    if (existing) {
      return existing;
    }
    const input = context.createGain();
    const gain = context.createGain();
    gain.gain.value = settings?.gain ?? 1;
    const panner = context.createStereoPanner();
    panner.pan.value = settings?.pan ?? 0;
    gain.connect(panner);
    panner.connect(master);
    const channel: Channel = { input, effects: [], gain, panner };
    this.syncEffects(channel, this.studio.trackEffects(trackId));
    this.channels.set(trackId, channel);
    return channel;
  }

  /**
   * Met les nœuds d'effets du canal en accord avec l'état du store : crée les
   * effets ajoutés, débranche les effets retirés, applique les réglages, et ne
   * rebranche la chaîne que si la liste ou l'ordre a changé.
   */
  private syncEffects(channel: Channel, states: EffectState[]): void {
    const context = channel.input.context;
    const current = new Map(channel.effects.map((effect) => [effect.id, effect]));
    const wanted = new Set(states.map((state) => state.id));
    for (const effect of channel.effects) {
      if (!wanted.has(effect.id)) {
        effect.dispose();
      }
    }
    const next = states.map((state) => {
      const effect = current.get(state.id) ?? EFFECT_DEFINITIONS[state.type].create(context, state.id);
      effect.update(state.params, state.bypass);
      return effect;
    });
    const reordered =
      next.length !== channel.effects.length || next.some((effect, index) => effect !== channel.effects[index]);
    channel.effects = next;
    if (reordered) {
      channel.input.disconnect();
      for (const effect of next) {
        effect.output.disconnect();
      }
      let previous: AudioNode = channel.input;
      for (const effect of next) {
        previous.connect(effect.input);
        previous = effect.output;
      }
      previous.connect(channel.gain);
    }
  }

  private disposeChannel(trackId: string): void {
    const channel = this.channels.get(trackId);
    if (!channel) {
      return;
    }
    channel.input.disconnect();
    for (const effect of channel.effects) {
      effect.dispose();
    }
    channel.gain.disconnect();
    channel.panner.disconnect();
    this.channels.delete(trackId);
  }

  private applyChannelSettings(settings: Map<string, ChannelSettings>): void {
    for (const [trackId, channel] of this.channels) {
      const target = settings.get(trackId);
      if (target) {
        setAudioParam(channel.gain.gain, target.gain, channel.gain.context);
        setAudioParam(channel.panner.pan, target.pan, channel.panner.context);
      }
    }
  }

  /** Bus de sortie commun à toutes les pistes, réglé par le volume général. */
  private masterFor(context: AudioContext): GainNode {
    if (!this.master || this.master.context !== context) {
      // Nouveau contexte audio : les anciens canaux ne peuvent plus servir.
      for (const trackId of [...this.channels.keys()]) {
        this.disposeChannel(trackId);
      }
      this.master = context.createGain();
      this.master.connect(context.destination);
    }
    this.master.gain.value = this.studio.mixer().masterVolume;
    return this.master;
  }

  /** Coupe les sources et le minuteur sans modifier l'état du transport ; les canaux restent en place. */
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
    this.playingTracks = [];
    this.activeLoop = null;
  }
}

function applyLoop(source: AudioBufferSourceNode, loop: LoopRegion | null): void {
  source.loop = !!loop;
  if (loop) {
    source.loopStart = loop.start;
    source.loopEnd = loop.end;
  }
}
