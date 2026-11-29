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
import { computePeaks } from '../../shared/utils/waveform-peaks';

/** Nombre de tranches dessinées, quelle que soit la largeur de l'écran. */
export const WAVEFORM_BUCKETS = 1000;
/** Pas des flèches du clavier, en secondes. */
export const KEYBOARD_STEP = 5;

/**
 * Forme d'onde d'une piste avec tête de lecture. Un clic (ou les flèches du
 * clavier) demande un déplacement : le composant émet la position voulue,
 * c'est le moteur de lecture qui l'applique.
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
  readonly seek = output<number>();

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly width = signal(0);

  readonly peaks = computed(() => computePeaks(this.buffer(), WAVEFORM_BUCKETS));
  /** Part de la largeur occupée par cette piste si elle est plus courte que le morceau. */
  readonly widthRatio = computed(() => {
    const duration = this.duration();
    return duration > 0 ? Math.min(1, (this.buffer().duration || 0) / duration) : 1;
  });
  readonly playheadPercent = computed(() => {
    const duration = this.duration();
    return duration > 0 ? Math.min(100, (this.position() / duration) * 100) : 0;
  });
  readonly valueText = computed(
    () => `${formatSeconds(this.position())} sur ${formatSeconds(this.duration())}`,
  );

  constructor() {
    afterRenderEffect(() => this.draw(this.peaks(), this.widthRatio(), this.width()));

    // Redessine quand la largeur change (fenêtre redimensionnée, panneau ouvert…).
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => this.width.set(host.clientWidth));
      observer.observe(host);
      inject(DestroyRef).onDestroy(() => observer.disconnect());
    }
  }

  onClick(event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (rect.width <= 0) {
      return;
    }
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    this.seek.emit(ratio * this.duration());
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

  private draw(peaks: { min: number; max: number }[], widthRatio: number, _width: number): void {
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
    peaks.forEach((peak, index) => {
      const top = middle - peak.max * middle;
      const bottom = middle - peak.min * middle;
      context.fillRect(index * barWidth, top, Math.max(1, barWidth), Math.max(1, bottom - top));
    });
  }
}

function formatSeconds(seconds: number): string {
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)} min ${total % 60} s`;
}
