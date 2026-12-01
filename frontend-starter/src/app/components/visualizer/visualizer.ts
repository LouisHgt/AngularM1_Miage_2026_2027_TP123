import { Component, DestroyRef, ElementRef, afterNextRender, inject, signal, viewChild } from '@angular/core';
import { MusicVisualizerService } from '../../shared/services/music-visualizer.service';

/**
 * Fond animé WebGL du studio (bonus). Le composant prête son canvas au service,
 * qui dessine ; il affiche par-dessus le nom du preset et quelques commandes.
 */
@Component({
  selector: 'app-visualizer',
  templateUrl: './visualizer.html',
  styleUrl: './visualizer.css',
  host: { '(document:fullscreenchange)': 'syncFullscreen()' },
})
export class VisualizerComponent {
  readonly visualizer = inject(MusicVisualizerService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  readonly fullscreen = signal(false);

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => void this.visualizer.attach(this.canvas().nativeElement));
    destroyRef.onDestroy(() => this.visualizer.detach());
  }

  /** Plein écran sur le visuel seul, pour le regarder en grand (Échap pour sortir). */
  toggleFullscreen(): void {
    if (typeof document === 'undefined') {
      return;
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      this.host.nativeElement.requestFullscreen?.().catch(() => undefined);
    }
  }

  syncFullscreen(): void {
    this.fullscreen.set(document.fullscreenElement === this.host.nativeElement);
  }
}
