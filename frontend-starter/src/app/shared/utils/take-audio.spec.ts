import {
  RECORDING_MIME_TYPES,
  asciiFileName,
  baseMimeType,
  extensionFor,
  pickRecordingMimeType,
  placeTake,
  recordingLatency,
  stripAudioExtension,
} from './take-audio';

/** Faux contexte : `createBuffer` donne de vrais tableaux de canaux. */
const context = {
  createBuffer: (channels: number, length: number, sampleRate: number) => {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate, getChannelData: (index: number) => data[index] };
  },
} as unknown as BaseAudioContext;

function buffer(channels: number[][], sampleRate = 10): AudioBuffer {
  const data = channels.map((values) => Float32Array.from(values));
  return {
    numberOfChannels: channels.length,
    length: data[0].length,
    sampleRate,
    duration: data[0].length / sampleRate,
    getChannelData: (index: number) => data[index],
  } as unknown as AudioBuffer;
}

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

  it('cale une prise plus loin dans le morceau en ajoutant du silence devant', () => {
    const placed = placeTake(context, buffer([[1, 2, 3], [4, 5, 6]]), 0.2);
    expect(placed.length).toBe(5);
    expect([...placed.getChannelData(0)]).toEqual([0, 0, 1, 2, 3]);
    expect([...placed.getChannelData(1)]).toEqual([0, 0, 4, 5, 6]);
  });

  it('avec une latence plus grande que la position de départ, retire le début de la prise', () => {
    const placed = placeTake(context, buffer([[1, 2, 3, 4]]), -0.1);
    expect([...placed.getChannelData(0)]).toEqual([2, 3, 4]);
  });

  it('ne produit jamais un tampon vide', () => {
    expect(placeTake(context, buffer([[1, 2]]), -5).length).toBe(1);
  });

  it('additionne les latences annoncées par le contexte', () => {
    expect(recordingLatency({ baseLatency: 0.01, outputLatency: 0.04 } as unknown as BaseAudioContext)).toBeCloseTo(0.05);
    expect(recordingLatency({} as BaseAudioContext)).toBe(0);
  });
});
