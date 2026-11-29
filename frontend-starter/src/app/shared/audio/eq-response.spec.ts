import { EQ_BANDS } from './effects/eq-effect';
import { eqResponse, logFrequencies } from './eq-response';

const at = (gains: Record<string, number>, frequency: number) => eqResponse(EQ_BANDS, gains, [frequency])[0];

describe('eqResponse', () => {
  it('un EQ à plat ne change rien, sur tout le spectre', () => {
    const response = eqResponse(EQ_BANDS, {}, logFrequencies(50));
    expect(response.every((db) => Math.abs(db) < 1e-9)).toBe(true);
  });

  it('une cloche à +6 dB monte de 6 dB à sa fréquence et presque rien loin d’elle', () => {
    expect(at({ b1k: 6 }, 1000)).toBeCloseTo(6, 1);
    expect(Math.abs(at({ b1k: 6 }, 60))).toBeLessThan(0.3);
  });

  it('une cloche à -6 dB est symétrique de +6 dB', () => {
    expect(at({ b1k: -6 }, 1000)).toBeCloseTo(-6, 1);
  });

  it('le plateau grave monte tout le bas du spectre, pas les aigus', () => {
    expect(at({ b60: 6 }, 20)).toBeCloseTo(6, 0);
    expect(Math.abs(at({ b60: 6 }, 5000))).toBeLessThan(0.1);
  });

  it('le plateau aigu monte le haut du spectre', () => {
    expect(at({ b12k: -9 }, 20000)).toBeLessThan(-6);
    expect(Math.abs(at({ b12k: -9 }, 100))).toBeLessThan(0.1);
  });

  it('les bandes en série s’additionnent en dB', () => {
    const both = at({ b400: 3, b1k: 3 }, 630);
    expect(both).toBeCloseTo(at({ b400: 3 }, 630) + at({ b1k: 3 }, 630), 6);
  });
});

describe('logFrequencies', () => {
  it('va de 20 Hz à 20 kHz avec un pas constant en octaves', () => {
    const frequencies = logFrequencies(4);
    expect(frequencies[0]).toBeCloseTo(20);
    expect(frequencies[3]).toBeCloseTo(20000);
    expect(frequencies[1] / frequencies[0]).toBeCloseTo(frequencies[2] / frequencies[1]);
  });
});
