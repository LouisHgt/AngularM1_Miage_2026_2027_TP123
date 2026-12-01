import { Component, DestroyRef, ElementRef, afterNextRender, inject, viewChild } from '@angular/core';
import { MusicVisualizerService } from '../../shared/services/music-visualizer.service';
import { VisualizerControlsComponent } from '../visualizer-controls/visualizer-controls';

/**
 * Fond animé WebGL du studio (bonus). Le composant prête son canvas au service,
 * qui dessine. Ses commandes ne s'affichent par-dessus qu'en plein écran : dans le
 * studio, le visuel est derrière les panneaux et ses commandes sont dans la barre d'état.
 */
@Component({
  selector: 'app-visualizer',
  imports: [VisualizerControlsComponent],
  templateUrl: './visualizer.html',
  styleUrl: './visualizer.css',
  host: { '(document:fullscreenchange)': 'visualizer.syncFullscreen()' },
})
export class VisualizerComponent {
  readonly visualizer = inject(MusicVisualizerService);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => void this.visualizer.attach(this.canvas().nativeElement));
    destroyRef.onDestroy(() => this.visualizer.detach());
  }
}
