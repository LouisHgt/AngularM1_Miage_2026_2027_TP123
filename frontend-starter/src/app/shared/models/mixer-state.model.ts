import { LoopRegion } from '../utils/loop-region';

/** Shared transport and mixer state for the studio. */
export interface MixerState {
  selectedTrackId: string | null;
  playingTrackId: string | null;
  position: number;
  isPlaying: boolean;
  masterVolume: number;
  mutedTrackIds: string[];
  soloTrackIds: string[];
  /** Volume de chaque piste (gain, de 0 à `MAX_VOLUME`). Absent = `DEFAULT_VOLUME`. */
  trackVolumes: Record<string, number>;
  /** Balance de chaque piste, de -1 (gauche) à 1 (droite). Absent = 0 (centre). */
  trackPans: Record<string, number>;
  /** Région A–B (mission A4). Elle reste dessinée même quand la boucle est désactivée. */
  loop: LoopRegion | null;
  loopEnabled: boolean;
  /** Vitesse de lecture (mission A5) : 0.8 = 80 %, sans changer la hauteur. */
  playbackRate: number;
  /** Transposition en demi-tons, sans changer la vitesse. */
  semitones: number;
}

export const DEFAULT_VOLUME = 1;
/** Un peu au-dessus de 1 pour pouvoir remonter un stem faible. */
export const MAX_VOLUME = 1.5;
export const DEFAULT_PAN = 0;

export function trackVolume(mixer: MixerState, trackId: string): number {
  return mixer.trackVolumes[trackId] ?? DEFAULT_VOLUME;
}

export function trackPan(mixer: MixerState, trackId: string): number {
  return mixer.trackPans[trackId] ?? DEFAULT_PAN;
}
