/** Région bouclée, en secondes : la lecture revient à `start` en atteignant `end`. */
export interface LoopRegion {
  start: number;
  end: number;
}

/** Une boucle plus courte serait inaudible et impossible à viser à la souris. */
export const MIN_LOOP_LENGTH = 0.1;

/**
 * Construit une région valide à partir de deux points dans n'importe quel ordre :
 * remet A avant B et borne à la durée du morceau. Renvoie `null` si la région est
 * trop courte (simple clic plutôt que glissement, par exemple).
 */
export function normalizeLoop(a: number, b: number, duration: number): LoopRegion | null {
  const start = Math.max(0, Math.min(a, b));
  const end = Math.min(duration, Math.max(a, b));
  return end - start >= MIN_LOOP_LENGTH ? { start, end } : null;
}

/**
 * Déplace un seul point de la boucle (bouton « A » ou « B » sur la position de
 * lecture). Sans boucle existante, l'autre point est le début ou la fin du morceau.
 */
export function setLoopPoint(
  loop: LoopRegion | null,
  point: 'start' | 'end',
  seconds: number,
  duration: number,
): LoopRegion | null {
  const current = loop ?? { start: 0, end: duration };
  const next = { ...current, [point]: seconds };
  return normalizeLoop(next.start, next.end, duration);
}

/**
 * Position réelle quand la lecture tourne en boucle. `raw` est la position qu'on
 * aurait sans boucle (départ + temps écoulé) : passé `end`, on repart de `start`.
 */
export function loopedPosition(raw: number, loop: LoopRegion | null): number {
  if (!loop || raw < loop.end) {
    return raw;
  }
  const length = loop.end - loop.start;
  return loop.start + ((raw - loop.end) % length);
}

export function sameLoop(a: LoopRegion | null, b: LoopRegion | null): boolean {
  return a === b || (!!a && !!b && a.start === b.start && a.end === b.end);
}
