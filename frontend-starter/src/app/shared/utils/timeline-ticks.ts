/** Pas possibles entre deux repères chiffrés de la règle, en secondes. */
export const RULER_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600] as const;
/** Écart minimal entre deux repères chiffrés, en pixels : « 12:30 » doit tenir. */
export const MIN_LABEL_SPACING_PX = 64;

export interface RulerTick {
  seconds: number;
  /** Position sur la règle, de 0 à 100. */
  percent: number;
  /** Repère chiffré (sinon simple graduation). */
  major: boolean;
  label: string;
}

/** Plus petit pas qui laisse au moins `MIN_LABEL_SPACING_PX` entre deux chiffres. */
export function rulerStep(duration: number, width: number): number {
  if (duration <= 0 || width <= 0) {
    return RULER_STEPS[RULER_STEPS.length - 1];
  }
  const maxLabels = Math.max(1, Math.floor(width / MIN_LABEL_SPACING_PX));
  return RULER_STEPS.find((step) => duration / step <= maxLabels) ?? RULER_STEPS[RULER_STEPS.length - 1];
}

/**
 * Repères de la règle : un chiffre à chaque pas, et des graduations entre deux
 * (cinq intervalles pour un pas de 5, 10, 15… secondes, deux sinon).
 */
export function rulerTicks(duration: number, width: number): RulerTick[] {
  if (duration <= 0 || width <= 0) {
    return [];
  }
  const step = rulerStep(duration, width);
  const divisions = step % 5 === 0 ? 5 : 2;
  const minor = step / divisions;
  const ticks: RulerTick[] = [];
  for (let index = 0; index * minor <= duration + 1e-9; index++) {
    const seconds = index * minor;
    const major = index % divisions === 0;
    ticks.push({ seconds, percent: (seconds / duration) * 100, major, label: major ? formatClock(seconds) : '' });
  }
  return ticks;
}

/** « 1:05 » : minutes et secondes. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds + 1e-6));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
