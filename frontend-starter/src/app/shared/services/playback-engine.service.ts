import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { setAudioParam } from '../audio/audio-param';
import { EFFECT_DEFINITIONS } from '../audio/effect-definitions';
import { STRETCH_FACTORY, StretchNode } from '../audio/stretch';
import { AudioEffect, EffectState } from '../models/audio-effect.model';
import { trackPan, trackVolume } from '../models/mixer-state.model';
import { StudioTrack } from '../models/studio-track.model';
import { audibleTrackIds, sameIds } from '../utils/audible-tracks';
import { LoopRegion, loopedPosition, sameLoop } from '../utils/loop-region';
import { isFreeTrack, takeSchedule, trackEnd } from '../utils/track-timing';
import { AudioContextService } from './audio-context.service';
import { StudioStore } from './studio.store';

/**
 * Délai entre la création des sources et leur départ commun, en secondes.
 * Il laisse le temps de créer toutes les sources avant l'instant `when`.
 */
export const START_DELAY = 0.05;
const POSITION_REFRESH_MS = 50;
/**
 * Avance avec laquelle les prises sont reprogrammées pour le tour de boucle
 * suivant, en secondes. Elle couvre un minuteur ralenti (onglet en arrière-plan :
 * une fois par seconde) ; le départ lui-même est programmé sur l'horloge audio.
 */
export const LOOP_LOOKAHEAD = 1.2;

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
  /** Lecteur Signalsmith de la piste (A5), créé au premier changement de vitesse ou de tonalité. */
  stretch: { buffer: AudioBuffer; node: Promise<StretchNode> } | null;
}

/** Vitesse et tonalité demandées. */
interface Pitch {
  rate: number;
  semitones: number;
}

const samePitch = (a: Pitch, b: Pitch): boolean => a.rate === b.rate && a.semitones === b.semitones;

/** À 100 % et sans transposition, les sources natives suffisent : exactes et peu coûteuses. */
const usesStretch = (pitch: Pitch): boolean => pitch.rate !== 1 || pitch.semitones !== 0;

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
 *
 * Vitesse et tonalité (mission A5) : dès qu'elles quittent 100 % / 0, chaque
 * piste est jouée par un nœud Signalsmith Stretch (AudioWorklet + WASM) au lieu
 * d'une `AudioBufferSourceNode`. `playbackRate` changerait aussi la hauteur ;
 * Signalsmith règle la vitesse et la hauteur séparément. Le canal de la piste
 * (effets, volume, balance) ne change pas.
 *
 * Prises (B5) : une prise est une piste « libre » (`startAt`). Elle est jouée
 * telle qu'elle a été enregistrée, à sa vitesse et à sa hauteur d'origine, par
 * une `AudioBufferSourceNode` qui démarre quand le morceau atteint sa position :
 * la vitesse et la tonalité du morceau ne s'y appliquent pas. En boucle, elle est
 * reprogrammée à l'avance pour chaque tour, sur l'horloge audio.
 */
@Injectable({ providedIn: 'root' })
export class PlaybackEngineService {
  private readonly audioContext = inject(AudioContextService);
  private readonly studio = inject(StudioStore);
  private readonly stretchFactory = inject(STRETCH_FACTORY);

  private sources: AudioBufferSourceNode[] = [];
  /** Lecteurs Signalsmith en cours, quand la vitesse ou la tonalité est modifiée. */
  private stretchNodes: StretchNode[] = [];
  /** Vitesse de la lecture en cours : la position avance de `rate` secondes par seconde. */
  private activeRate = 1;
  private handledPitch: Pitch = { rate: 1, semitones: 0 };
  /** Retard des nœuds Signalsmith, mesuré une fois. */
  private stretchLatency: number | null = null;
  /** Canal (effets, gain et balance) de chaque piste déjà jouée. */
  private channels = new Map<string, Channel>();
  /** Vrai si le studio contenait déjà des stems au dernier changement de pistes. */
  private hadStems = false;
  /** Originaux coupés automatiquement à l'arrivée des stems, à réactiver s'ils disparaissent. */
  private autoMutedOriginals: string[] = [];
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
  /** Prises de la lecture en cours, avec leur canal. */
  private playingTakes: { track: StudioTrack; channel: Channel }[] = [];
  /** Sources des prises programmées, avec l'instant où elles s'arrêtent. */
  private takeSources: { source: AudioBufferSourceNode; end: number }[] = [];
  /** Tours de boucle déjà programmés pour les prises. */
  private takeLoopPasses = 0;

  readonly isPlaying = computed(() => this.studio.mixer().isPlaying);
  /** Position de lecture en secondes. */
  readonly position = computed(() => this.studio.mixer().position);
  /** Durée de la piste la plus longue, en secondes. */
  readonly duration = computed(() =>
    this.studio.tracks().reduce((longest, track) => Math.max(longest, trackEnd(track)), 0),
  );
  readonly error = signal('');
  /**
   * Bus master, après le volume général : ce qu'on entend. Les vu-mètres et le
   * spectre (B3) s'y branchent sans que le moteur les connaisse. Null avant la
   * première lecture, parce que l'`AudioContext` n'est créé qu'après un geste.
   */
  private readonly masterOutput = signal<GainNode | null>(null);
  readonly output = this.masterOutput.asReadonly();
  /** Vrai pendant le chargement de Signalsmith et la copie des pistes (première fois seulement). */
  readonly preparing = signal(false);
  readonly pitch = computed(
    (): Pitch => {
      const { playbackRate, semitones } = this.studio.mixer();
      return { rate: playbackRate, semitones };
    },
    { equal: samePitch },
  );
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
    // Vitesse et tonalité changées pendant la lecture (A5).
    effect(() => {
      const pitch = this.pitch();
      untracked(() => this.onPitchChanged(pitch));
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
      const pitch = this.pitch();
      this.handledPitch = pitch;
      const loop = this.loopFor(offset);
      // Pistes synchronisées (original, stems) : elles suivent la vitesse et la tonalité.
      const playable = tracks.filter((track) => !isFreeTrack(track) && offset < trackEnd(track));
      const channels = playable.map((track) => this.channelFor(context, master, track.id, settings.get(track.id)));
      // Prises : jouées à leur vitesse d'origine (même déjà finies : une boucle peut les rejouer).
      const takes = tracks
        .filter(isFreeTrack)
        .map((track) => ({ track, channel: this.channelFor(context, master, track.id, settings.get(track.id)) }));
      let when: number;
      if (usesStretch(pitch)) {
        const nodes = await this.prepareStretch(context, playable, channels);
        if (run !== this.run) {
          return;
        }
        // Même instant, même position, même vitesse pour tous les lecteurs : ils restent synchronisés.
        when = context.currentTime + Math.max(START_DELAY, await this.latencyOf(nodes));
        if (run !== this.run) {
          return;
        }
        for (const node of nodes) {
          void node.schedule({
            active: true,
            output: when,
            outputTime: when,
            input: offset,
            rate: pitch.rate,
            semitones: pitch.semitones,
            loopStart: loop?.start ?? 0,
            loopEnd: loop?.end ?? 0,
          });
        }
        this.stretchNodes = nodes;
        this.activeRate = pitch.rate;
      } else {
        // Même instant de départ et même offset pour toutes les pistes : elles restent synchronisées.
        when = context.currentTime + START_DELAY;
        this.sources = playable.map((track, index) => {
          const source = context.createBufferSource();
          source.buffer = track.buffer;
          applyLoop(source, loop);
          source.connect(channels[index].input);
          source.start(when, offset);
          return source;
        });
        this.activeRate = 1;
      }
      this.playingTakes = takes;
      this.takeLoopPasses = 0;
      this.scheduleTakes(offset, when, pitch.rate, loop ? when + (loop.end - offset) / pitch.rate : null);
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

  /**
   * Programme les prises pour une lecture qui part de la position `from` à
   * l'instant `at`, à la vitesse `rate` du morceau. `until` : fin du tour de
   * boucle (les sources s'y arrêtent), ou null sans boucle.
   */
  private scheduleTakes(from: number, at: number, rate: number, until: number | null): void {
    if (this.playingTakes.length === 0) {
      return;
    }
    const context = this.audioContext.getOrCreate();
    for (const { track, channel } of this.playingTakes) {
      const plan = takeSchedule(track, from, at, rate);
      if (!plan || (until !== null && plan.when >= until)) {
        continue;
      }
      const source = context.createBufferSource();
      source.buffer = track.buffer;
      source.connect(channel.input);
      source.start(plan.when, plan.offset);
      if (until !== null) {
        source.stop(until);
      }
      this.takeSources.push({ source, end: until ?? Number.POSITIVE_INFINITY });
    }
  }

  /**
   * En boucle, les prises ne peuvent pas boucler seules (elles ne suivent pas la
   * position du morceau) : chaque tour est programmé à l'avance, au sample près,
   * à l'instant où la lecture revient à A.
   */
  private scheduleNextLoopPasses(): void {
    const loop = this.activeLoop;
    if (!loop || this.playingTakes.length === 0) {
      return;
    }
    const now = this.audioContext.getOrCreate().currentTime;
    const rate = this.activeRate;
    const period = (loop.end - loop.start) / rate;
    const firstWrap = this.startedAt + (loop.end - this.startOffset) / rate;
    for (;;) {
      const at = firstWrap + this.takeLoopPasses * period;
      if (at - now > LOOP_LOOKAHEAD) {
        break;
      }
      this.takeLoopPasses++;
      const end = at + period;
      if (end <= now) {
        continue; // Tour déjà passé (minuteur très en retard) : rien à jouer.
      }
      // Tour déjà commencé (minuteur en retard) : on rattrape à la bonne position.
      const start = Math.max(at, now + START_DELAY);
      this.scheduleTakes(loop.start + (start - at) * rate, start, rate, end);
    }
    this.takeSources = this.takeSources.filter((entry) => entry.end > now);
  }

  /** Lecteur Signalsmith de chaque piste, avec ses échantillons (créés une seule fois par piste). */
  private async prepareStretch(context: AudioContext, tracks: StudioTrack[], channels: Channel[]): Promise<StretchNode[]> {
    this.preparing.set(true);
    try {
      return await Promise.all(tracks.map((track, index) => this.stretchFor(context, channels[index], track)));
    } finally {
      this.preparing.set(false);
    }
  }

  private stretchFor(context: AudioContext, channel: Channel, track: StudioTrack): Promise<StretchNode> {
    if (channel.stretch?.buffer === track.buffer) {
      return channel.stretch.node;
    }
    const previous = channel.stretch?.node;
    const node = (async () => {
      const stretch = previous ? await previous : await this.stretchFactory(context);
      if (previous) {
        await stretch.dropBuffers(); // La piste a été remplacée (même identifiant, nouveau son).
      } else {
        stretch.connect(channel.input);
      }
      const samples = Array.from({ length: track.buffer.numberOfChannels }, (_, index) =>
        track.buffer.getChannelData(index),
      );
      await stretch.addBuffers(samples);
      return stretch;
    })();
    const entry = { buffer: track.buffer, node };
    channel.stretch = entry;
    // Un échec (AudioWorklet indisponible…) ne doit pas bloquer les essais suivants.
    node.catch(() => {
      if (channel.stretch === entry) {
        channel.stretch = null;
      }
    });
    return node;
  }

  private async latencyOf(nodes: StretchNode[]): Promise<number> {
    if (this.stretchLatency === null) {
      const latencies = await Promise.all(nodes.map((node) => node.latency()));
      this.stretchLatency = Math.max(0, ...latencies);
    }
    return this.stretchLatency;
  }

  private onPitchChanged(pitch: Pitch): void {
    if (samePitch(pitch, this.handledPitch)) {
      return;
    }
    this.handledPitch = pitch;
    if (!this.isPlaying()) {
      return;
    }
    const position = this.elapsed();
    if (this.playingTakes.length > 0) {
      // Les prises sont programmées pour l'ancienne vitesse : on relance tout à la même position.
      void this.startAt(position);
      return;
    }
    const now = this.audioContext.getOrCreate().currentTime;
    if (usesStretch(pitch) && this.stretchNodes.length > 0 && now > this.startedAt) {
      // Déjà joué par Signalsmith : on change vitesse et tonalité en direct, sans couper.
      for (const node of this.stretchNodes) {
        void node.schedule({ output: now, rate: pitch.rate, semitones: pitch.semitones });
      }
      this.startOffset = position;
      this.startedAt = now;
      this.activeRate = pitch.rate;
      return;
    }
    // Passage entre lecture native et Signalsmith : on relance à la même position.
    void this.startAt(position);
  }

  private tick(): void {
    this.scheduleNextLoopPasses();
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
    const played = Math.max(0, context.currentTime - this.startedAt) * this.activeRate;
    return loopedPosition(this.startOffset + played, this.activeLoop);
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
    if (this.playingTakes.length > 0) {
      // Les prises sont programmées pour l'ancienne boucle : on relance à la même position.
      void this.startAt(position);
      return;
    }
    const now = this.audioContext.getOrCreate().currentTime;
    if (this.stretchNodes.length > 0) {
      if (now <= this.startedAt) {
        void this.startAt(position); // Lecteurs pas encore partis : on reprogramme le départ.
        return;
      }
      for (const node of this.stretchNodes) {
        void node.schedule({ output: now, loopStart: loop?.start ?? 0, loopEnd: loop?.end ?? 0 });
      }
    }
    // Les sources lisent `loop`, `loopStart` et `loopEnd` en direct : pas besoin de les recréer.
    for (const source of this.sources) {
      applyLoop(source, loop);
    }
    // Nouveau point de départ du calcul de position, sauf si les sources n'ont pas encore démarré.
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
   *
   * Si les stems disparaissent (brouillon supprimé), l'original est réactivé :
   * sinon plus aucune piste ne serait audible.
   */
  private muteOriginalWhenStemsArrive(tracks: StudioTrack[]): void {
    const hasStems = tracks.some((track) => track.kind === 'stem');
    const muted = this.studio.mixer().mutedTrackIds;
    if (hasStems && !this.hadStems) {
      const originals = tracks
        .filter((track) => track.kind === 'original' && !muted.includes(track.id))
        .map((track) => track.id);
      this.autoMutedOriginals = originals;
      this.studio.updateMixer({ mutedTrackIds: [...muted, ...originals] });
    } else if (!hasStems && this.hadStems) {
      const toRestore = this.autoMutedOriginals;
      this.autoMutedOriginals = [];
      this.studio.updateMixer({ mutedTrackIds: muted.filter((id) => !toRestore.includes(id)) });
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
    const channel: Channel = { input, effects: [], gain, panner, stretch: null };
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
    channel.stretch?.node
      .then((node) => {
        node.disconnect();
        return node.dropBuffers();
      })
      .catch(() => undefined);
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

  /**
   * Position de lecture à cet instant précis, calculée sur l'horloge audio.
   * `position()` n'est mise à jour que toutes les 50 ms : l'enregistrement (B5) a
   * besoin de mieux pour caler une prise sur le morceau.
   */
  positionNow(): number {
    return this.isPlaying() ? this.elapsed() : this.position();
  }

  /**
   * Bus master, créé s'il n'existe pas encore. L'écoute de l'entrée live (B4) s'y
   * branche : elle passe ainsi par le volume général et apparaît sur les vu-mètres
   * de sortie, même avant la première lecture.
   */
  masterBus(): GainNode {
    return this.masterFor(this.audioContext.getOrCreate());
  }

  /** Bus de sortie commun à toutes les pistes, réglé par le volume général. */
  private masterFor(context: AudioContext): GainNode {
    if (!this.master || this.master.context !== context) {
      // Nouveau contexte audio : les anciens canaux ne peuvent plus servir.
      for (const trackId of [...this.channels.keys()]) {
        this.disposeChannel(trackId);
      }
      this.stretchLatency = null;
      this.master = context.createGain();
      this.master.connect(context.destination);
      this.masterOutput.set(this.master);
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
    for (const node of this.stretchNodes) {
      void node.stop();
    }
    this.stretchNodes = [];
    for (const { source } of this.takeSources) {
      try {
        source.stop();
      } catch {
        // Déjà arrêtée.
      }
      source.disconnect();
    }
    this.takeSources = [];
    this.playingTakes = [];
    this.takeLoopPasses = 0;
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
