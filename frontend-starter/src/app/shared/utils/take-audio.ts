/**
 * Formats essayés pour `MediaRecorder`, du préféré au moins bon. WebM/Opus est le
 * format natif de Chrome ; Ogg/Opus celui de Firefox ; MP4 celui de Safari. Tous
 * sont acceptés par le backend (`audio/webm`, `audio/ogg`, `audio/mp4`).
 */
export const RECORDING_MIME_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];

/** Premier format que le navigateur sait enregistrer, ou `''` pour le laisser choisir. */
export function pickRecordingMimeType(isSupported: (type: string) => boolean): string {
  return RECORDING_MIME_TYPES.find((type) => isSupported(type)) ?? '';
}

/**
 * Type MIME sans ses paramètres : `audio/webm;codecs=opus` → `audio/webm`. C'est
 * le type que le backend compare à sa liste et enregistre (Multer retire lui aussi
 * les paramètres) ; l'envoyer déjà simplifié ne dépend pas de ce détail du parseur.
 */
export function baseMimeType(type: string): string {
  return type.split(';')[0].trim().toLowerCase() || 'audio/webm';
}

/** « Morceau.mp3 » → « Morceau » : le titre d'une prise ne garde pas l'extension du fichier d'origine. */
export function stripAudioExtension(name: string): string {
  return name.replace(/\.(mp3|wav|ogg|oga|m4a|mp4|webm|flac|aac)$/i, '').trim();
}

/**
 * Nom de fichier en ASCII. Multer lit le nom de fichier d'un envoi multipart en
 * Latin-1 : un tiret long ou un accent y devenait « â ». Le titre, envoyé comme
 * champ de formulaire, garde lui ses accents.
 */
export function asciiFileName(name: string): string {
  const ascii = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[–—]/g, '-')
    .replace(/[^A-Za-z0-9 ._()-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return ascii || 'prise';
}

export function extensionFor(type: string): string {
  return { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a' }[baseMimeType(type)] ?? 'webm';
}

/**
 * Cale une prise sur le morceau : toutes les pistes du studio commencent à 0, donc
 * une prise qui commence à `offset` secondes reçoit autant de silence devant elle.
 * Un `offset` négatif (latence plus grande que la position de départ) retire le
 * début de la prise au lieu d'ajouter du silence.
 */
export function placeTake(context: BaseAudioContext, take: AudioBuffer, offset: number): AudioBuffer {
  const shift = Math.round(offset * take.sampleRate);
  const length = Math.max(1, take.length + shift);
  const placed = context.createBuffer(take.numberOfChannels, length, take.sampleRate);
  for (let channel = 0; channel < take.numberOfChannels; channel++) {
    const source = take.getChannelData(channel);
    const target = placed.getChannelData(channel);
    if (shift >= 0) {
      target.set(source, shift);
    } else {
      target.set(source.subarray(Math.min(source.length, -shift)));
    }
  }
  return placed;
}

/** Latence aller-retour compensée sur une prise, en secondes. */
export function recordingLatency(context: BaseAudioContext): number {
  const audio = context as Partial<Pick<AudioContext, 'baseLatency' | 'outputLatency'>>;
  return Math.max(0, (audio.baseLatency ?? 0) + (audio.outputLatency ?? 0));
}
