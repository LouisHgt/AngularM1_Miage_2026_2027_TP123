import { StudioTrack } from '../models/studio-track.model';

/**
 * Piste « libre » : une prise placée à une position du morceau et jouée à sa
 * vitesse d'origine, sans la vitesse ni la tonalité du morceau.
 */
export function isFreeTrack(track: StudioTrack): boolean {
  return track.startAt !== undefined;
}

/** Début de la piste sur le morceau, en secondes. */
export function trackStart(track: StudioTrack): number {
  return track.startAt ?? 0;
}

/**
 * Durée occupée sur le morceau, en secondes du morceau. Une prise enregistrée à
 * 70 % dure 10 s réelles mais couvre 7 s du morceau.
 */
export function trackSpan(track: StudioTrack): number {
  const duration = track.buffer.duration || 0;
  return isFreeTrack(track) ? duration * (track.recordedRate ?? 1) : duration;
}

/** Fin de la piste sur le morceau, en secondes. */
export function trackEnd(track: StudioTrack): number {
  return trackStart(track) + trackSpan(track);
}

/**
 * Où et quand démarrer la source d'une prise, pour une lecture qui part de la
 * position `from` du morceau à l'instant `at` (horloge audio), à la vitesse `rate`.
 * La prise est jouée à sa vitesse d'origine : seul son départ suit le morceau.
 * Renvoie null si la prise est déjà finie à cette position.
 */
export function takeSchedule(
  track: StudioTrack,
  from: number,
  at: number,
  rate: number,
): { when: number; offset: number } | null {
  const start = trackStart(track);
  const recordedRate = track.recordedRate ?? 1;
  if (from < start) {
    // Le morceau atteindra le début de la prise dans (start − from) / rate secondes.
    return { when: at + (start - from) / Math.max(0.01, rate), offset: 0 };
  }
  // Déjà commencée : on reprend au moment de la prise qui correspond à cette position.
  const offset = (from - start) / recordedRate;
  return offset < (track.buffer.duration || 0) ? { when: at, offset } : null;
}
