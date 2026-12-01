/** Audio data loaded and ready for use by the studio. */
export interface StudioTrack {
  id: string;
  name: string;
  kind: 'original' | 'stem' | 'recording';
  buffer: AudioBuffer;
  /**
   * Prise (B5) : position du morceau, en secondes, où commence le son de la prise.
   * Une piste sans `startAt` commence à 0 et suit la vitesse et la tonalité du
   * morceau ; une prise est jouée telle qu'elle a été enregistrée (voir
   * `PlaybackEngineService`). Peut être négatif si le début de la prise précède le morceau.
   */
  startAt?: number;
  /** Prise : vitesse du morceau pendant l'enregistrement (1 = 100 %). */
  recordedRate?: number;
}
