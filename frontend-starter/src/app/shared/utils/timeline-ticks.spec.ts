import { MIN_LABEL_SPACING_PX, formatClock, rulerStep, rulerTicks } from './timeline-ticks';

describe('rulerStep', () => {
  it('choisit le plus petit pas qui laisse de la place aux chiffres', () => {
    // 5 min sur 1 000 px : au plus 15 chiffres, donc un repère toutes les 30 s.
    expect(rulerStep(300, 1000)).toBe(30);
    expect(rulerStep(300, 1000) * Math.floor(1000 / MIN_LABEL_SPACING_PX)).toBeGreaterThanOrEqual(300);
    expect(rulerStep(10, 1000)).toBe(1);
  });

  it('passe à de grands pas pour un morceau long sur une règle étroite', () => {
    expect(rulerStep(600, 300)).toBe(300); // 4 chiffres au plus sur 300 px
    expect(rulerStep(3600, 300)).toBe(600); // au-delà, le plus grand pas
  });

  it('reste valable sans durée ni largeur', () => {
    expect(rulerStep(0, 500)).toBeGreaterThan(0);
    expect(rulerStep(60, 0)).toBeGreaterThan(0);
  });
});

describe('rulerTicks', () => {
  it('pose un chiffre à chaque pas et des graduations entre deux', () => {
    const ticks = rulerTicks(60, 640); // pas de 10 s, graduation toutes les 2 s
    const majors = ticks.filter((tick) => tick.major);
    expect(majors.map((tick) => tick.label)).toEqual(['0:00', '0:10', '0:20', '0:30', '0:40', '0:50', '1:00']);
    expect(ticks).toHaveLength(31);
    expect(ticks[1]).toMatchObject({ seconds: 2, major: false, label: '' });
  });

  it('place les repères en pourcentage de la durée', () => {
    const ticks = rulerTicks(60, 640);
    expect(ticks.find((tick) => tick.label === '0:30')?.percent).toBeCloseTo(50);
    expect(ticks.at(-1)?.percent).toBeCloseTo(100);
  });

  it('ne dessine rien sans durée', () => {
    expect(rulerTicks(0, 640)).toEqual([]);
  });
});

describe('formatClock', () => {
  it('écrit minutes et secondes', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(65.9)).toBe('1:05');
    expect(formatClock(600)).toBe('10:00');
  });
});
