import { Component, DestroyRef, ElementRef, computed, inject, input, output, signal } from '@angular/core';
import { LoopRegion } from '../../shared/utils/loop-region';
import { rulerTicks } from '../../shared/utils/timeline-ticks';

/**
 * Règle de temps au-dessus des pistes : graduations, boucle A–B et tête de
 * lecture. Un clic demande un déplacement ; au clavier, on se déplace déjà avec
 * les formes d'onde, d'où une règle cachée aux lecteurs d'écran.
 */
@Component({
  selector: 'app-timeline-ruler',
  templateUrl: './timeline-ruler.html',
  styleUrl: './timeline-ruler.css',
})
export class TimelineRulerComponent {
  readonly duration = input(0);
  readonly position = input(0);
  readonly loop = input<LoopRegion | null>(null);
  readonly loopEnabled = input(false);
  readonly seek = output<number>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly width = signal(0);

  readonly ticks = computed(() => rulerTicks(this.duration(), this.width()));
  readonly playheadPercent = computed(() => {
    const duration = this.duration();
    return duration > 0 ? Math.min(100, Math.max(0, (this.position() / duration) * 100)) : 0;
  });
  readonly loopStyle = computed(() => {
    const loop = this.loop();
    const duration = this.duration();
    if (!loop || duration <= 0) {
      return null;
    }
    return { left: (loop.start / duration) * 100, width: ((loop.end - loop.start) / duration) * 100 };
  });

  constructor() {
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => this.width.set(this.host.clientWidth));
      observer.observe(this.host);
      inject(DestroyRef).onDestroy(() => observer.disconnect());
    }
  }

  /** Utilisé par les tests (jsdom ne mesure rien). */
  setWidth(width: number): void {
    this.width.set(width);
  }

  onClick(event: MouseEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (rect.width <= 0 || this.duration() <= 0) {
      return;
    }
    this.seek.emit(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) * this.duration());
  }
}
