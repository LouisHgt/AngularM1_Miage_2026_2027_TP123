import { Component, DestroyRef, ElementRef, afterNextRender, inject, input, viewChild } from '@angular/core';
import { SpectrumSource } from '../../shared/models/audio-levels.model';
import { fitCanvas, startAnimationLoop } from '../../shared/utils/animation-loop';
import { frequencyToRatio } from '../../shared/utils/spectrum-bands';
import { SPECTRUM_COLORS } from '../../shared/utils/studio-theme';

/** Repères de fréquence dessinés sous les barres. */
export const SPECTRUM_MARKS: ReadonlyArray<{ hz: number; text: string }> = [
  { hz: 100, text: '100' },
  { hz: 1000, text: '1k' },
  { hz: 10000, text: '10k' },
];

const COLORS = SPECTRUM_COLORS;

/**
 * Analyseur de spectre en temps réel (mission B3) : des barres de 30 Hz à 16 kHz
 * sur une échelle logarithmique, graves à gauche, aigus à droite. Comme le
 * vu-mètre, il lit sa source à chaque image et ne connaît pas le graphe audio.
 */
@Component({
  selector: 'app-spectrum',
  templateUrl: './spectrum.html',
  styleUrl: './spectrum.css',
})
export class SpectrumComponent {
  readonly source = input.required<SpectrumSource>();
  readonly label = input('Sortie');
  /** Nombre de barres dessinées. */
  readonly bands = input(40);

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const stop = startAnimationLoop(() => this.frame());
      destroyRef.onDestroy(stop);
    });
  }

  /** Une image : lit les bandes et les dessine. */
  frame(): void {
    const values = this.source().readSpectrum(this.bands());
    const canvas = this.canvas().nativeElement;
    const context = canvas.getContext('2d');
    if (!context) {
      return; // Pas de canvas (tests jsdom) : rien à dessiner.
    }
    const { width, height } = fitCanvas(canvas);
    const pixelRatio = height / Math.max(1, canvas.clientHeight || height);
    const labelHeight = Math.round(10 * pixelRatio);
    const plotHeight = Math.max(1, height - labelHeight);
    context.clearRect(0, 0, width, height);

    // Repères verticaux et leur fréquence.
    context.font = `${Math.round(9 * pixelRatio)}px Inter, system-ui, sans-serif`;
    context.textBaseline = 'bottom';
    context.textAlign = 'center';
    for (const mark of SPECTRUM_MARKS) {
      const x = Math.round(frequencyToRatio(mark.hz) * width);
      context.fillStyle = COLORS.grid;
      context.fillRect(x, 0, 1, plotHeight);
      context.fillStyle = COLORS.mark;
      context.fillText(mark.text, Math.min(width - 8 * pixelRatio, Math.max(8 * pixelRatio, x)), height);
    }

    const slot = width / Math.max(1, values.length);
    const barWidth = Math.max(1, slot - Math.max(1, Math.round(slot * 0.2)));
    const gradient = context.createLinearGradient(0, plotHeight, 0, 0);
    gradient.addColorStop(0, COLORS.bar);
    gradient.addColorStop(1, COLORS.top);
    context.fillStyle = gradient;
    values.forEach((value, index) => {
      const barHeight = Math.round(Math.min(1, Math.max(0, value)) * plotHeight);
      if (barHeight > 0) {
        context.fillRect(index * slot, plotHeight - barHeight, barWidth, barHeight);
      }
    });
  }
}
