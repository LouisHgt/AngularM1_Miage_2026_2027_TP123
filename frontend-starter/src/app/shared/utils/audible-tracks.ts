import { MixerState } from '../models/mixer-state.model';
import { StudioTrack } from '../models/studio-track.model';

/**
 * Pistes que l'on doit entendre : si au moins une piste est en solo, seulement
 * les pistes en solo ; sinon toutes les pistes qui ne sont pas coupées (mute).
 */
export function audibleTrackIds(
  tracks: readonly StudioTrack[],
  mixer: Pick<MixerState, 'mutedTrackIds' | 'soloTrackIds'>,
): Set<string> {
  const solo = mixer.soloTrackIds.filter((id) => tracks.some((track) => track.id === id));
  const audible = solo.length > 0
    ? tracks.filter((track) => solo.includes(track.id))
    : tracks.filter((track) => !mixer.mutedTrackIds.includes(track.id));
  return new Set(audible.map((track) => track.id));
}

export function sameIds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}
