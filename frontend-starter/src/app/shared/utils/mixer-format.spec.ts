import { formatPan, formatVolume } from './mixer-format';

describe('formatVolume', () => {
  it('affiche le gain en pourcentage', () => {
    expect(formatVolume(1)).toBe('100 %');
    expect(formatVolume(0.456)).toBe('46 %');
    expect(formatVolume(1.5)).toBe('150 %');
  });
});

describe('formatPan', () => {
  it('affiche C au centre, G à gauche et D à droite', () => {
    expect(formatPan(0)).toBe('C');
    expect(formatPan(-0.3)).toBe('G 30');
    expect(formatPan(1)).toBe('D 100');
  });

  it('considère une balance presque nulle comme centrée', () => {
    expect(formatPan(0.004)).toBe('C');
  });
});
