import { Injectable, signal } from '@angular/core';
import * as chain from '../audio/effect-chain';
import { MAX_RATE, MAX_SEMITONES, MIN_RATE } from '../audio/stretch';
import { EffectState, EffectType } from '../models/audio-effect.model';
import { MAX_VOLUME, MixerState } from '../models/mixer-state.model';
import { LoopRegion, normalizeLoop, setLoopPoint } from '../utils/loop-region';
import { StudioTrack } from '../models/studio-track.model';
import { LIVE_INPUT_ID } from '../models/live-input.model';

const INITIAL_MIXER_STATE: MixerState = {
  selectedTrackId: null,
  playingTrackId: null,
  position: 0,
  isPlaying: false,
  masterVolume: 1,
  mutedTrackIds: [],
  soloTrackIds: [],
  trackVolumes: {},
  trackPans: {},
  loop: null,
  loopEnabled: false,
  playbackRate: 1,
  semitones: 0,
};

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function toggle(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];
}

/** Chaîne de départ : un EQ à plat pour une piste, EQ + distorsion + delay pour l'entrée live (B4). */
function defaultChainFor(trackId: string): EffectState[] {
  return trackId === LIVE_INPUT_ID ? chain.defaultInputChain(trackId) : chain.defaultChain(trackId);
}

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _removed, ...rest } = record;
  return rest;
}

/** Owns the shared in-memory state of an open studio. */
@Injectable({ providedIn: 'root' })
export class StudioStore {
  readonly tracks = signal<StudioTrack[]>([]);
  readonly mixer = signal<MixerState>(INITIAL_MIXER_STATE);
  /**
   * Chaîne d'effets de chaque piste qui a été réglée (mission A3). Une piste
   * absente a la chaîne par défaut : un EQ à plat. Séparé de `mixer`, qui change
   * à chaque rafraîchissement de la position de lecture.
   */
  readonly effects = signal<Record<string, EffectState[]>>({});
  private nextEffectId = 0;

  addTrack(track: StudioTrack): void {
    this.tracks.update((tracks) => {
      const index = tracks.findIndex((item) => item.id === track.id);
      if (index === -1) {
        return [...tracks, track];
      }
      const updated = [...tracks];
      updated[index] = track;
      return updated;
    });
  }

  /** Met à jour une partie de l'état du mixage (transport, volumes…). */
  updateMixer(patch: Partial<MixerState>): void {
    this.mixer.update((state) => ({ ...state, ...patch }));
  }

  toggleMute(trackId: string): void {
    this.mixer.update((state) => ({ ...state, mutedTrackIds: toggle(state.mutedTrackIds, trackId) }));
  }

  /** Plusieurs pistes peuvent être en solo en même temps. */
  toggleSolo(trackId: string): void {
    this.mixer.update((state) => ({ ...state, soloTrackIds: toggle(state.soloTrackIds, trackId) }));
  }

  setTrackVolume(trackId: string, volume: number): void {
    this.mixer.update((state) => ({
      ...state,
      trackVolumes: { ...state.trackVolumes, [trackId]: clamp(volume, 0, MAX_VOLUME) },
    }));
  }

  setTrackPan(trackId: string, pan: number): void {
    this.mixer.update((state) => ({
      ...state,
      trackPans: { ...state.trackPans, [trackId]: clamp(pan, -1, 1) },
    }));
  }

  setMasterVolume(volume: number): void {
    this.mixer.update((state) => ({ ...state, masterVolume: clamp(volume, 0, MAX_VOLUME) }));
  }

  /** Vitesse de lecture, au centième près, entre 50 % et 150 %. */
  setPlaybackRate(rate: number): void {
    this.updateMixer({ playbackRate: Math.round(clamp(rate, MIN_RATE, MAX_RATE) * 100) / 100 });
  }

  /** Transposition en demi-tons entiers, entre -12 et +12. */
  setSemitones(semitones: number): void {
    this.updateMixer({ semitones: Math.round(clamp(semitones, -MAX_SEMITONES, MAX_SEMITONES)) });
  }

  /**
   * Définit la boucle entre deux points (glissement sur la forme d'onde) et l'active.
   * Renvoie `false` si la région est trop courte : la boucle n'a pas changé.
   */
  setLoop(a: number, b: number, duration: number): boolean {
    return this.applyLoop(normalizeLoop(a, b, duration));
  }

  /** Place A ou B sur `seconds` (boutons du transport) et active la boucle ; `false` si trop court. */
  setLoopPoint(point: 'start' | 'end', seconds: number, duration: number): boolean {
    return this.applyLoop(setLoopPoint(this.mixer().loop, point, seconds, duration));
  }

  toggleLoop(): void {
    this.mixer.update((state) => ({ ...state, loopEnabled: !!state.loop && !state.loopEnabled }));
  }

  clearLoop(): void {
    this.updateMixer({ loop: null, loopEnabled: false });
  }

  private applyLoop(loop: LoopRegion | null): boolean {
    if (loop) {
      this.updateMixer({ loop, loopEnabled: true });
    }
    return !!loop;
  }

  selectTrack(trackId: string | null): void {
    this.updateMixer({ selectedTrackId: trackId });
  }

  /** Chaîne d'effets d'une piste, EQ en premier. */
  trackEffects(trackId: string): EffectState[] {
    return this.effects()[trackId] ?? defaultChainFor(trackId);
  }

  addEffect(trackId: string, type: EffectType): void {
    this.updateChain(trackId, (effects) => chain.addEffect(effects, type, `fx-${++this.nextEffectId}`));
  }

  removeEffect(trackId: string, effectId: string): void {
    this.updateChain(trackId, (effects) => chain.removeEffect(effects, effectId));
  }

  moveEffect(trackId: string, effectId: string, direction: -1 | 1): void {
    this.updateChain(trackId, (effects) => chain.moveEffect(effects, effectId, direction));
  }

  setEffectParam(trackId: string, effectId: string, key: string, value: number): void {
    this.updateChain(trackId, (effects) => chain.setEffectParam(effects, effectId, key, value));
  }

  resetEffect(trackId: string, effectId: string): void {
    this.updateChain(trackId, (effects) => chain.resetEffect(effects, effectId));
  }

  toggleEffectBypass(trackId: string, effectId: string): void {
    this.updateChain(trackId, (effects) => chain.toggleBypass(effects, effectId));
  }

  private updateChain(trackId: string, change: (effects: EffectState[]) => EffectState[]): void {
    this.effects.update((all) => ({ ...all, [trackId]: change(all[trackId] ?? defaultChainFor(trackId)) }));
  }

  /** Vide le studio : à appeler quand on ouvre ou quitte le studio d'un morceau. */
  clear(): void {
    this.tracks.set([]);
    this.mixer.set(INITIAL_MIXER_STATE);
    this.effects.set({});
  }

  removeTrack(id: string): void {
    this.tracks.update((tracks) => tracks.filter((track) => track.id !== id));
    this.effects.update((all) => without(all, id));
    this.mixer.update((state) => ({
      ...state,
      selectedTrackId: state.selectedTrackId === id ? null : state.selectedTrackId,
      playingTrackId: state.playingTrackId === id ? null : state.playingTrackId,
      mutedTrackIds: state.mutedTrackIds.filter((trackId) => trackId !== id),
      soloTrackIds: state.soloTrackIds.filter((trackId) => trackId !== id),
      trackVolumes: without(state.trackVolumes, id),
      trackPans: without(state.trackPans, id),
    }));
  }
}
