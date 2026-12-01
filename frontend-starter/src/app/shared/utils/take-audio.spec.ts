import {
  RECORDING_MIME_TYPES,
  asciiFileName,
  baseMimeType,
  extensionFor,
  pickRecordingMimeType,
  nudgeToSongSeconds,
  recordingLatency,
  stripAudioExtension,
  takeStartAt,
} from './take-audio';

describe('take-audio', () => {
  it('choisit le premier format enregistrable, WebM/Opus d’abord', () => {
    expect(pickRecordingMimeType(() => true)).toBe('audio/webm;codecs=opus');
    expect(pickRecordingMimeType((type) => type.startsWith('audio/ogg'))).toBe('audio/ogg;codecs=opus');
    expect(pickRecordingMimeType(() => false)).toBe('');
    expect(RECORDING_MIME_TYPES[0]).toBe('audio/webm;codecs=opus');
  });

  it('simplifie le type MIME et en déduit l’extension', () => {
    expect(baseMimeType('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(baseMimeType('Audio/OGG; codecs=opus')).toBe('audio/ogg');
    expect(baseMimeType('')).toBe('audio/webm');
    expect(extensionFor('audio/webm;codecs=opus')).toBe('webm');
    expect(extensionFor('audio/ogg')).toBe('ogg');
    expect(extensionFor('audio/mp4')).toBe('m4a');
    expect(extensionFor('audio/inconnu')).toBe('webm');
  });

  it('retire l’extension du morceau d’origine', () => {
    expect(stripAudioExtension('Take It To The Limit.mp3')).toBe('Take It To The Limit');
    expect(stripAudioExtension('prise.WEBM')).toBe('prise');
    expect(stripAudioExtension('Studio audio')).toBe('Studio audio');
  });

  it('donne un nom de fichier en ASCII (Multer lit les noms en Latin-1)', () => {
    expect(asciiFileName('Été — Prise 1')).toBe('Ete - Prise 1');
    expect(asciiFileName('Eagles [4K] - Prise 2')).toBe('Eagles 4K - Prise 2');
    expect(asciiFileName('★★★')).toBe('prise');
  });

  it('place la prise à la position du départ, moins la latence', () => {
    expect(takeStartAt(10, 0.05, 1)).toBeCloseTo(9.95);
  });

  it('à une autre vitesse, convertit la latence en temps du morceau', () => {
    // À 50 %, 100 ms de retard réel ne couvrent que 50 ms du morceau.
    expect(takeStartAt(10, 0.1, 0.5)).toBeCloseTo(9.95);
  });

  it('peut commencer avant le morceau (latence plus grande que le départ)', () => {
    expect(takeStartAt(0.02, 0.05, 1)).toBeCloseTo(-0.03);
  });

  it('convertit le décalage manuel en secondes du morceau', () => {
    expect(nudgeToSongSeconds(-20, 1)).toBeCloseTo(-0.02);
    expect(nudgeToSongSeconds(20, 0.5)).toBeCloseTo(0.01);
  });

  it('additionne les latences annoncées par le contexte', () => {
    expect(recordingLatency({ baseLatency: 0.01, outputLatency: 0.04 } as unknown as BaseAudioContext)).toBeCloseTo(0.05);
    expect(recordingLatency({} as BaseAudioContext)).toBe(0);
  });

  it('ajoute la latence d’entrée annoncée par le navigateur', () => {
    const context = { baseLatency: 0.01, outputLatency: 0.04 } as unknown as BaseAudioContext;
    expect(recordingLatency(context, 0.012)).toBeCloseTo(0.062);
    expect(recordingLatency(context, -1)).toBeCloseTo(0.05);
  });
});
