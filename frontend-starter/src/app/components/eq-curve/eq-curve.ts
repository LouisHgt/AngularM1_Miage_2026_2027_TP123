import { Component, computed, input, output } from '@angular/core';
import { formatParam } from '../../shared/audio/effect-definitions';
import { EQ_BANDS, EQ_MAX_GAIN, EqBand } from '../../shared/audio/effects/eq-effect';
import { eqResponse, logFrequencies } from '../../shared/audio/eq-response';

export const EQ_WIDTH = 600;
export const EQ_HEIGHT = 180;
const LEFT = 36;
const RIGHT = EQ_WIDTH - 10;
const TOP = 10;
const BOTTOM = EQ_HEIGHT - 22;
/** L'axe vertical va un peu au-delà de ±12 dB pour que les poignées restent visibles. */
const DB_RANGE = 15;
const MIN_FREQUENCY = 20;
const MAX_FREQUENCY = 20000;
const STEP = 0.5;

export interface EqBandChange {
  key: string;
  value: number;
}

/**
 * Courbe de l'EQ graphique, éditable : chaque bande a une poignée qu'on monte
 * ou descend à la souris ou au clavier. Le composant émet le gain voulu ;
 * c'est le store qui le range.
 */
@Component({
  selector: 'app-eq-curve',
  templateUrl: './eq-curve.html',
  styleUrl: './eq-curve.css',
})
export class EqCurveComponent {
  /** Gain de chaque bande en dB, par clé de bande. */
  readonly gains = input.required<Record<string, number>>();
  readonly sampleRate = input(44100);
  /** EQ contourné : la courbe est grisée. */
  readonly bypassed = input(false);
  readonly bandChange = output<EqBandChange>();

  readonly bands = EQ_BANDS;
  readonly width = EQ_WIDTH;
  readonly height = EQ_HEIGHT;
  readonly bottom = BOTTOM;
  readonly left = LEFT;
  readonly right = RIGHT;
  private readonly frequencies = logFrequencies(160, MIN_FREQUENCY, MAX_FREQUENCY);

  readonly curvePath = computed(() => {
    const response = eqResponse(EQ_BANDS, this.gains(), this.frequencies, this.sampleRate());
    return response
      .map((db, index) => `${index === 0 ? 'M' : 'L'} ${xFor(this.frequencies[index]).toFixed(1)} ${yFor(db).toFixed(1)}`)
      .join(' ');
  });
  readonly zeroY = yFor(0);
  readonly dbLines = [-12, -6, 6, 12].map((db) => ({ db, y: yFor(db), label: `${db > 0 ? '+' : ''}${db}` }));
  readonly frequencyLines = [50, 100, 200, 500, 1000, 2000, 5000, 10000].map((frequency) => ({
    x: xFor(frequency),
    label: frequency >= 1000 ? `${frequency / 1000}k` : `${frequency}`,
  }));

  private dragging: EqBand | null = null;

  gain(band: EqBand): number {
    return this.gains()[band.key] ?? 0;
  }

  handleX(band: EqBand): number {
    return xFor(band.frequency);
  }

  handleY(band: EqBand): number {
    return yFor(this.gain(band));
  }

  valueText(band: EqBand): string {
    return `${band.label} : ${formatParam('dB', this.gain(band))}`;
  }

  onKeydown(band: EqBand, event: KeyboardEvent): void {
    const gain = this.gain(band);
    const targets: Record<string, number> = {
      ArrowUp: gain + STEP,
      ArrowRight: gain + STEP,
      ArrowDown: gain - STEP,
      ArrowLeft: gain - STEP,
      PageUp: gain + 3,
      PageDown: gain - 3,
      Home: -EQ_MAX_GAIN,
      End: EQ_MAX_GAIN,
      Backspace: 0,
      Delete: 0,
    };
    if (!(event.key in targets)) {
      return;
    }
    event.preventDefault();
    this.emit(band, targets[event.key]);
  }

  onPointerDown(band: EqBand, event: PointerEvent): void {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    const handle = event.currentTarget as SVGElement;
    handle.focus();
    handle.setPointerCapture?.(event.pointerId);
    this.dragging = band;
  }

  onPointerMove(event: PointerEvent): void {
    if (!this.dragging) {
      return;
    }
    const svg = (event.currentTarget as SVGElement).ownerSVGElement ?? (event.currentTarget as SVGSVGElement);
    const rect = svg.getBoundingClientRect();
    if (rect.height <= 0) {
      return;
    }
    const y = ((event.clientY - rect.top) / rect.height) * EQ_HEIGHT;
    this.emit(this.dragging, dbFor(y));
  }

  onPointerUp(): void {
    this.dragging = null;
  }

  private emit(band: EqBand, raw: number): void {
    const value = Math.min(EQ_MAX_GAIN, Math.max(-EQ_MAX_GAIN, Math.round(raw / STEP) * STEP));
    if (value !== this.gain(band)) {
      this.bandChange.emit({ key: band.key, value });
    }
  }
}

function xFor(frequency: number): number {
  return LEFT + (Math.log(frequency / MIN_FREQUENCY) / Math.log(MAX_FREQUENCY / MIN_FREQUENCY)) * (RIGHT - LEFT);
}

function yFor(db: number): number {
  const clamped = Math.min(DB_RANGE, Math.max(-DB_RANGE, db));
  return TOP + ((DB_RANGE - clamped) / (2 * DB_RANGE)) * (BOTTOM - TOP);
}

function dbFor(y: number): number {
  return DB_RANGE - ((y - TOP) / (BOTTOM - TOP)) * 2 * DB_RANGE;
}
