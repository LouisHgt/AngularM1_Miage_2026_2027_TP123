import { loopedPosition, MIN_LOOP_LENGTH, normalizeLoop, sameLoop, setLoopPoint } from './loop-region';

describe('normalizeLoop', () => {
  it('remet A avant B, quel que soit le sens du glissement', () => {
    expect(normalizeLoop(20, 12, 100)).toEqual({ start: 12, end: 20 });
  });

  it('borne la région au morceau', () => {
    expect(normalizeLoop(-5, 130, 100)).toEqual({ start: 0, end: 100 });
  });

  it('refuse une région trop courte', () => {
    expect(normalizeLoop(10, 10 + MIN_LOOP_LENGTH / 2, 100)).toBeNull();
  });
});

describe('setLoopPoint', () => {
  it('sans boucle, A va jusqu’à la fin du morceau et B part du début', () => {
    expect(setLoopPoint(null, 'start', 30, 100)).toEqual({ start: 30, end: 100 });
    expect(setLoopPoint(null, 'end', 30, 100)).toEqual({ start: 0, end: 30 });
  });

  it('déplace un seul bord d’une boucle existante', () => {
    expect(setLoopPoint({ start: 10, end: 20 }, 'end', 25, 100)).toEqual({ start: 10, end: 25 });
  });

  it('placer A après B inverse les bords', () => {
    expect(setLoopPoint({ start: 10, end: 20 }, 'start', 30, 100)).toEqual({ start: 20, end: 30 });
  });
});

describe('loopedPosition', () => {
  const loop = { start: 10, end: 14 };

  it('ne change rien sans boucle ou avant B', () => {
    expect(loopedPosition(50, null)).toBe(50);
    expect(loopedPosition(3, loop)).toBe(3);
    expect(loopedPosition(13.9, loop)).toBe(13.9);
  });

  it('repart de A en atteignant B, autant de fois que nécessaire', () => {
    expect(loopedPosition(14, loop)).toBe(10);
    expect(loopedPosition(15, loop)).toBe(11);
    expect(loopedPosition(14 + 4 * 3 + 1.5, loop)).toBeCloseTo(11.5);
  });
});

describe('sameLoop', () => {
  it('compare les bords', () => {
    expect(sameLoop({ start: 1, end: 2 }, { start: 1, end: 2 })).toBe(true);
    expect(sameLoop({ start: 1, end: 2 }, null)).toBe(false);
    expect(sameLoop(null, null)).toBe(true);
  });
});
