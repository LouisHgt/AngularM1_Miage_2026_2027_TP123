import { computePeaks } from './waveform-peaks';

function fakeBuffer(channels: number[][]): AudioBuffer {
  return {
    numberOfChannels: channels.length,
    length: channels[0].length,
    getChannelData: (index: number) => Float32Array.from(channels[index]),
  } as unknown as AudioBuffer;
}

describe('computePeaks', () => {
  it('renvoie le nombre de tranches demandé', () => {
    const buffer = fakeBuffer([new Array(100).fill(0)]);
    expect(computePeaks(buffer, 10)).toHaveLength(10);
  });

  it('garde le min et le max de chaque tranche', () => {
    const buffer = fakeBuffer([[0.1, -0.5, 0.3, 0.9, -0.2, 0.4]]);
    expect(computePeaks(buffer, 2)).toEqual([
      { min: -0.5, max: expect.closeTo(0.3) },
      { min: expect.closeTo(-0.2), max: expect.closeTo(0.9) },
    ]);
  });

  it('combine les canaux gauche et droit', () => {
    const buffer = fakeBuffer([
      [0.2, 0.2],
      [-0.8, 0.6],
    ]);
    expect(computePeaks(buffer, 1)).toEqual([{ min: expect.closeTo(-0.8), max: expect.closeTo(0.6) }]);
  });

  it('dessine un silence comme une ligne plate', () => {
    const buffer = fakeBuffer([new Array(8).fill(0)]);
    expect(computePeaks(buffer, 4).every((peak) => peak.min === 0 && peak.max === 0)).toBe(true);
  });

  it('accepte plus de tranches que d’échantillons', () => {
    const buffer = fakeBuffer([[0.5, -0.5]]);
    expect(computePeaks(buffer, 4)).toHaveLength(4);
  });
});
