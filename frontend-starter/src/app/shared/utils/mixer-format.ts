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
