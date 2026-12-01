import { Component, inject } from '@angular/core';
import { MusicVisualizerService } from '../../shared/services/music-visualizer.service';

/**
 * Commandes du fond animé (bonus) : nom du preset, précédent / suivant, changement
 * automatique, plein écran. Placées dans la barre d'état du studio (le visuel est
 * derrière les panneaux) et par-dessus le visuel en plein écran.
 */
@Component({
  selector: 'app-visualizer-controls',
  templateUrl: './visualizer-controls.html',
  styleUrl: './visualizer-controls.css',
})
export class VisualizerControlsComponent {
  readonly visualizer = inject(MusicVisualizerService);
}
