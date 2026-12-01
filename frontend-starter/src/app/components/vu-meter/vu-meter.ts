import { Component, DestroyRef, ElementRef, afterNextRender, inject, input, viewChild } from '@angular/core';
import { ChannelLevel, LevelSource, METER_FLOOR_DB } from '../../shared/models/audio-levels.model';
import { startAnimationLoop, fitCanvas } from '../../shared/utils/animation-loop';
import { PeakHold, dbToRatio, holdPeak, isClipping, smoothLevel } from '../../shared/utils/audio-levels';

/** Le témoin de saturation reste allumé ce temps après le dernier dépassement. */
export const CLIP_LED_MS = 1500;
/** Début des zones orange et rouge, en dBFS. */
export const WARN_DB = -12;
export const DANGER_DB = -3;

const COLORS = {
  track: '#e1ebe7',
  safe: '#1d755e',
  warn: '#d99a00',
  danger: '#c62828',
  peak: '#17312a',
  ledOff: '#c9d6d2',
};

interface ChannelState {
  shown: number;
  hold: PeakHold;
  clippedAt: number;
}

/**
 * Vu-mètre stéréo (mission B3) : une barre par canal, gauche en haut, droite en
 * bas. La barre suit le niveau RMS, le trait le crête récent, et le carré au bout
 * s'allume en rouge quand le signal sature (crête à 0 dBFS ou plus).
 *
 * Le composant lit sa source à chaque image et dessine sur un canvas : il ne
 * connaît pas le graphe audio, ce qui permet de le réutiliser pour l'entrée live (B4).
 */
@Component({
  selector: 'app-vu-meter',
  templateUrl: './vu-meter.html',
  styleUrl: './vu-meter.css',
})
export class VuMeterComponent {
  readonly source = input.required<LevelSource>();
  /** Ce qui est mesuré, pour le nom accessible (« Sortie », « Entrée »…). */
  readonly label = input('Sortie');

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly channels: [ChannelState, ChannelState] = [idleChannel(), idleChannel()];
  private lastFrame: number | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const stop = startAnimationLoop((now) => this.frame(now));
      destroyRef.onDestroy(stop);
    });
  }

  /** Une image : lit les niveaux, met à jour l'inertie, le crête et la saturation, puis dessine. */
  frame(now: number): void {
    const levels = this.source().readLevels();
    const elapsed = this.lastFrame === null ? 0 : now - this.lastFrame;
    this.lastFrame = now;
    [levels.left, levels.right].forEach((level, index) => this.update(this.channels[index], level, now, elapsed));
    this.draw(now);
  }

  /** État affiché d'un canal (exposé pour les tests). */
  channelState(index: 0 | 1): Readonly<ChannelState> {
    return this.channels[index];
  }

  private update(channel: ChannelState, level: ChannelLevel, now: number, elapsed: number): void {
    channel.shown = smoothLevel(channel.shown, level.rms, elapsed);
    channel.hold = holdPeak(channel.hold, level.peak, now);
    if (isClipping(level.peak)) {
      channel.clippedAt = now;
    }
  }

  private draw(now: number): void {
    const canvas = this.canvas().nativeElement;
    const context = canvas.getContext('2d');
    if (!context) {
      return; // Pas de canvas (tests jsdom) : rien à dessiner.
    }
    const { width, height } = fitCanvas(canvas);
    context.clearRect(0, 0, width, height);

    const gap = Math.max(2, Math.round(height * 0.12));
    const barHeight = (height - gap) / 2;
    const ledWidth = barHeight;
    const barWidth = Math.max(1, width - ledWidth - gap);
    const warnX = dbToRatio(WARN_DB) * barWidth;
    const dangerX = dbToRatio(DANGER_DB) * barWidth;

    this.channels.forEach((channel, index) => {
      const y = index * (barHeight + gap);
      context.fillStyle = COLORS.track;
      context.fillRect(0, y, barWidth, barHeight);

      // Barre RMS, colorée par zone : vert, puis orange, puis rouge près de 0 dB.
      const levelX = dbToRatio(channel.shown) * barWidth;
      const zones: [number, number, string][] = [
        [0, warnX, COLORS.safe],
        [warnX, dangerX, COLORS.warn],
        [dangerX, barWidth, COLORS.danger],
      ];
      for (const [start, end, color] of zones) {
        const right = Math.min(levelX, end);
        if (right > start) {
          context.fillStyle = color;
          context.fillRect(start, y, right - start, barHeight);
        }
      }

      // Trait de crête.
      if (channel.hold.db > METER_FLOOR_DB) {
        const peakX = Math.min(barWidth - 2, dbToRatio(channel.hold.db) * barWidth);
        context.fillStyle = COLORS.peak;
        context.fillRect(peakX, y, 2, barHeight);
      }

      // Témoin de saturation.
      context.fillStyle = now - channel.clippedAt <= CLIP_LED_MS ? COLORS.danger : COLORS.ledOff;
      context.fillRect(width - ledWidth, y, ledWidth, barHeight);
    });
  }
}

function idleChannel(): ChannelState {
  return { shown: METER_FLOOR_DB, hold: { db: METER_FLOOR_DB, at: 0 }, clippedAt: -Infinity };
}
