import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { LoopRegion } from '../../shared/utils/loop-region';
import { computePeaks } from '../../shared/utils/waveform-peaks';

/** Nombre de tranches dessinées, quelle que soit la largeur de l'écran. */
export const WAVEFORM_BUCKETS = 1000;
/** Pas des flèches du clavier, en secondes. */
export const KEYBOARD_STEP = 5;
/** En dessous de ce déplacement (pixels), un appui-relâché est un clic, pas un glissement. */
export const DRAG_THRESHOLD_PX = 4;

/**
 * Forme d'onde d'une piste avec tête de lecture. Un clic (ou les flèches du
 * clavier) demande un déplacement ; un glissement dessine une boucle A–B. Le
 * composant émet seulement ce qui est demandé : c'est le store et le moteur qui
 * l'appliquent.
 */
@Component({
  selector: 'app-waveform',
  templateUrl: './waveform.html',
  styleUrl: './waveform.css',
})
export class WaveformComponent {
  readonly buffer = input.required<AudioBuffer>();
  readonly label = input.required<string>();
  /** Position de lecture commune, en secondes. */
  readonly position = input(0);
  /** Durée du morceau le plus long : toutes les pistes partagent la même échelle de temps. */
  readonly duration = input(0);
  /** Début du son sur le morceau, en secondes (une prise placée en cours de morceau). */
  readonly start = input(0);
  /** Durée occupée sur le morceau, en secondes ; par défaut, celle du son. */
  readonly span = input<number | null>(null);
  /** Région A–B à dessiner, et si elle est active. */
  readonly loop = input<LoopRegion | null>(null);
  readonly loopEnabled = input(false);
  readonly seek = output<number>();
  /** Glissement terminé : les deux bords, dans l'ordre du geste. */
  readonly loopSelect = output<{ a: number; b: number }>();

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly width = signal(0);

  readonly peaks = computed(() => computePeaks(this.buffer(), WAVEFORM_BUCKETS));
  /** Part de la largeur occupée par cette piste si elle est plus courte que le morceau. */
  readonly widthRatio = computed(() => {
    const duration = this.duration();
    const span = this.span() ?? (this.buffer().duration || 0);
    return duration > 0 ? Math.min(1, span / duration) : 1;
  });
  /** Où commence le dessin, en part de la largeur (négatif si le son commence avant le morceau). */
  readonly startRatio = computed(() => {
    const duration = this.duration();
    return duration > 0 ? this.start() / duration : 0;
  });
  readonly playheadPercent = computed(() => {
    const duration = this.duration();
    return duration > 0 ? Math.min(100, (this.position() / duration) * 100) : 0;
  });
  /** Région en cours de glissement, affichée avant d'être validée. */
  readonly dragRegion = signal<{ a: number; b: number } | null>(null);
  /** Région affichée : celle qu'on dessine, sinon la boucle enregistrée. */
  readonly shownLoop = computed(() => {
    const drag = this.dragRegion();
    if (drag) {
      return { start: Math.min(drag.a, drag.b), end: Math.max(drag.a, drag.b) };
    }
    return this.loop();
  });
  readonly loopStyle = computed(() => {
    const loop = this.shownLoop();
    const duration = this.duration();
    if (!loop || duration <= 0) {
      return null;
    }
    return { left: (loop.start / duration) * 100, width: ((loop.end - loop.start) / duration) * 100 };
  });
  private dragStartX: number | null = null;
  private suppressClick = false;

  readonly valueText = computed(
    () => `${formatSeconds(this.position())} sur ${formatSeconds(this.duration())}`,
  );

  constructor() {
    afterRenderEffect(() => this.draw(this.peaks(), this.widthRatio(), this.startRatio(), this.width()));

    // Redessine quand la largeur change (fenêtre redimensionnée, panneau ouvert…).
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => this.width.set(host.clientWidth));
      observer.observe(host);
      inject(DestroyRef).onDestroy(() => observer.disconnect());
    }
  }

  onClick(event: MouseEvent): void {
    if (this.suppressClick) {
      this.suppressClick = false; // Ce « clic » terminait un glissement.
      return;
    }
    const seconds = this.secondsAt(event);
    if (seconds !== null) {
      this.seek.emit(seconds);
    }
  }

  onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    this.dragStartX = event.clientX;
    this.suppressClick = false;
  }

  onPointerMove(event: PointerEvent): void {
    if (this.dragStartX === null) {
      return;
    }
    if (!this.dragRegion() && Math.abs(event.clientX - this.dragStartX) < DRAG_THRESHOLD_PX) {
      return;
    }
    const element = event.currentTarget as HTMLElement;
    element.setPointerCapture?.(event.pointerId);
    const a = this.secondsAt(event, this.dragStartX);
    const b = this.secondsAt(event);
    if (a !== null && b !== null) {
      this.dragRegion.set({ a, b });
    }
  }

  onPointerUp(): void {
    const region = this.dragRegion();
    this.dragStartX = null;
    this.dragRegion.set(null);
    if (region) {
      this.suppressClick = true;
      this.loopSelect.emit(region);
    }
  }

  /** Temps (secondes) sous la position horizontale `clientX` du pointeur. */
  private secondsAt(event: MouseEvent, clientX = event.clientX): number | null {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (rect.width <= 0) {
      return null;
    }
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * this.duration();
  }

  onKeydown(event: KeyboardEvent): void {
    const targets: Record<string, number> = {
      ArrowLeft: this.position() - KEYBOARD_STEP,
      ArrowDown: this.position() - KEYBOARD_STEP,
      ArrowRight: this.position() + KEYBOARD_STEP,
      ArrowUp: this.position() + KEYBOARD_STEP,
      Home: 0,
      End: this.duration(),
    };
    if (!(event.key in targets)) {
      return;
    }
    event.preventDefault();
    this.seek.emit(Math.min(this.duration(), Math.max(0, targets[event.key])));
  }

  private draw(peaks: { min: number; max: number }[], widthRatio: number, startRatio: number, _width: number): void {
    const canvas = this.canvas().nativeElement;
    const context = canvas.getContext('2d');
    if (!context) {
      return; // Pas de canvas (tests jsdom) : rien à dessiner.
    }
    const pixelRatio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.floor(canvas.clientWidth * pixelRatio));
    const height = Math.max(1, Math.floor(canvas.clientHeight * pixelRatio));
    canvas.width = width;
    canvas.height = height;
    context.clearRect(0, 0, width, height);
    context.fillStyle = getComputedStyle(canvas).color;

    const middle = height / 2;
    const barWidth = (width * widthRatio) / peaks.length;
    const left = width * startRatio;
    peaks.forEach((peak, index) => {
      const top = middle - peak.max * middle;
      const bottom = middle - peak.min * middle;
      context.fillRect(left + index * barWidth, top, Math.max(1, barWidth), Math.max(1, bottom - top));
    });
  }
}

function formatSeconds(seconds: number): string {
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)} min ${total % 60} s`;
}
