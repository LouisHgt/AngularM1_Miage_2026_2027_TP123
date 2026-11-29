/** Volume affiché en pourcentage : 1 = 100 %. */
export function formatVolume(volume: number): string {
  return `${Math.round(volume * 100)} %`;
}

/** Balance affichée comme sur une table de mixage : « G 30 », « C », « D 75 ». */
export function formatPan(pan: number): string {
  const amount = Math.round(Math.abs(pan) * 100);
  if (amount === 0) {
    return 'C';
  }
  return `${pan < 0 ? 'G' : 'D'} ${amount}`;
}

/** Vitesse de lecture en pourcentage : 0.8 → « 80 % ». */
export function formatRate(rate: number): string {
  return `${Math.round(rate * 100)} %`;
}

/** Transposition : « 0 », « +2 demi-tons », « −1 demi-ton ». */
export function formatSemitones(semitones: number): string {
  if (semitones === 0) {
    return '0';
  }
  const unit = Math.abs(semitones) > 1 ? 'demi-tons' : 'demi-ton';
  return `${semitones > 0 ? '+' : '−'}${Math.abs(semitones)} ${unit}`;
}
