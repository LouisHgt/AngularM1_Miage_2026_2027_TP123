import { Injectable, signal } from '@angular/core';
import { MAX_VOLUME, MixerState } from '../models/mixer-state.model';
import { StudioTrack } from '../models/studio-track.model';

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
};

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function toggle(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];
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

  /** Vide le studio : à appeler quand on ouvre ou quitte le studio d'un morceau. */
  clear(): void {
    this.tracks.set([]);
    this.mixer.set(INITIAL_MIXER_STATE);
  }

  removeTrack(id: string): void {
    this.tracks.update((tracks) => tracks.filter((track) => track.id !== id));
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
