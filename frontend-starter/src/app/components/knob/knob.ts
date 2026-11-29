import { Component, computed, input, model } from '@angular/core';

/** Course de l'aiguille : 270°, de -135° (minimum) à +135° (maximum). */
const SWEEP = 270;
/** Pixels de glissement vertical pour parcourir toute la plage. */
const DRAG_RANGE_PX = 160;

/**
 * Bouton rotatif réutilisable (volume, balance, paramètres d'effets…).
 *
 * C'est un vrai contrôle accessible (`role="slider"`) :
 * - souris ou doigt : glisser vers le haut ou vers le bas ;
 * - clavier : flèches (un pas), Page haut/bas (dix pas), Début et Fin ;
 * - double-clic ou touche Retour arrière : valeur par défaut.
 *
 * Utilisation : `<app-knob label="Volume" [(value)]="volume" [min]="0" [max]="1" />`.
 */
@Component({
  selector: 'app-knob',
  templateUrl: './knob.html',
  styleUrl: './knob.css',
})
export class KnobComponent {
  /** Nom court affiché sous le bouton (« Volume »). */
  readonly label = input.required<string>();
  /** Nom complet pour les lecteurs d'écran (« Volume de Voix ») ; par défaut, `label`. */
  readonly ariaLabel = input<string | null>(null);
  readonly value = model.required<number>();
  readonly min = input(0);
  readonly max = input(1);
  readonly step = input(0.01);
  /** Valeur rendue par le double-clic. */
  readonly defaultValue = input<number | null>(null);
  /** Texte lu par les lecteurs d'écran et affiché sous le bouton. */
  readonly format = input<(value: number) => string>((value) => value.toFixed(2));
  /** Remplit l'arc depuis le centre (balance) plutôt que depuis le minimum (volume). */
  readonly bipolar = input(false);
  /** Taille en pixels. */
  readonly size = input(44);
  /** Échelle logarithmique : pour les fréquences, chaque octave occupe la même course. */
  readonly logarithmic = input(false);

  /** Position du bouton entre 0 (minimum) et 1 (maximum). */
  readonly ratio = computed(() => this.toRatio(this.value()));
  readonly angle = computed(() => -SWEEP / 2 + this.ratio() * SWEEP);
  readonly valueText = computed(() => this.format()(this.value()));
  readonly valueArc = computed(() =>
    this.bipolar() ? arcPath(Math.min(0, this.angle()), Math.max(0, this.angle())) : arcPath(-SWEEP / 2, this.angle()),
  );
  readonly trackArc = arcPath(-SWEEP / 2, SWEEP / 2);

  private dragStartY = 0;
  private dragStartRatio = 0;
  private dragging = false;

  onKeydown(event: KeyboardEvent): void {
    // En logarithmique, un pas = 1 % de la course (sinon un pas de 1 Hz serait inutilisable à 10 kHz).
    const by = (steps: number) => () =>
      this.logarithmic() ? this.fromRatio(this.ratio() + steps / 100) : this.value() + steps * this.step();
    const changes: Record<string, () => number> = {
      ArrowUp: by(1),
      ArrowRight: by(1),
      ArrowDown: by(-1),
      ArrowLeft: by(-1),
      PageUp: by(10),
      PageDown: by(-10),
      Home: () => this.min(),
      End: () => this.max(),
      Backspace: () => this.defaultValue() ?? this.value(),
    };
    const next = changes[event.key];
    if (!next) {
      return;
    }
    event.preventDefault();
    this.set(next());
  }

  onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    (event.currentTarget as HTMLElement).focus();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    this.dragging = true;
    this.dragStartY = event.clientY;
    this.dragStartRatio = this.ratio();
  }

  onPointerMove(event: PointerEvent): void {
    if (!this.dragging) {
      return;
    }
    // Vers le haut = plus fort. Maj enfoncée = réglage fin.
    const delta = (this.dragStartY - event.clientY) / DRAG_RANGE_PX;
    this.set(this.fromRatio(this.dragStartRatio + (event.shiftKey ? delta / 5 : delta)));
  }

  onPointerUp(): void {
    this.dragging = false;
  }

  reset(): void {
    const defaultValue = this.defaultValue();
    if (defaultValue !== null) {
      this.set(defaultValue);
    }
  }

  private toRatio(value: number): number {
    const [min, max] = [this.min(), this.max()];
    if (max <= min) {
      return 0;
    }
    if (this.logarithmic() && min > 0) {
      return Math.log(value / min) / Math.log(max / min);
    }
    return (value - min) / (max - min);
  }

  private fromRatio(ratio: number): number {
    const [min, max] = [this.min(), this.max()];
    const clamped = Math.min(1, Math.max(0, ratio));
    if (this.logarithmic() && min > 0) {
      return min * Math.pow(max / min, clamped);
    }
    return min + clamped * (max - min);
  }

  private set(raw: number): void {
    const step = this.step();
    const snapped = Math.round((raw - this.min()) / step) * step + this.min();
    // Arrondi pour éviter 0.30000000000000004 dans l'état et les attributs ARIA.
    const clamped = Number(Math.min(this.max(), Math.max(this.min(), snapped)).toFixed(6));
    if (clamped !== this.value()) {
      this.value.set(clamped);
    }
  }
}

/** Arc de cercle (rayon 16, centre 20,20) entre deux angles en degrés, 0° en haut. */
function arcPath(fromDeg: number, toDeg: number): string {
  if (toDeg - fromDeg < 0.5) {
    return '';
  }
  const point = (deg: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return `${(20 + 16 * Math.cos(rad)).toFixed(2)} ${(20 + 16 * Math.sin(rad)).toFixed(2)}`;
  };
  const largeArc = toDeg - fromDeg > 180 ? 1 : 0;
  return `M ${point(fromDeg)} A 16 16 0 ${largeArc} 1 ${point(toDeg)}`;
}
