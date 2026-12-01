import { setAudioParam } from '../audio-param';
import { BaseEffect } from './base-effect';

/** Retard maximal réservé par le `DelayNode`, en secondes. */
export const MAX_DELAY_SECONDS = 2;
/** Plafond de la réinjection : à 100 %, les répétitions ne s'éteindraient jamais. */
export const MAX_FEEDBACK = 0.9;

/**
 * Delay (mission B4) : des répétitions du son, de plus en plus faibles.
 *
 * ```text
 * entrée ─┬─→ dry ───────────────────────→ sortie
 *         └─→ DelayNode ─┬─→ wet ────────→ sortie
 *               ↑        └─→ feedback ─┐
 *               └──────────────────────┘
 * ```
 *
 * La boucle de réinjection est permise par la Web Audio API parce qu'elle contient
 * un `DelayNode`. Le mélange est à puissance constante, comme la reverb.
 */
export class DelayEffect extends BaseEffect {
  private readonly delay: DelayNode;
  private readonly feedback: GainNode;
  private readonly dry: GainNode;
  private readonly wet: GainNode;

  constructor(context: BaseAudioContext, id: string) {
    super(context, id, 'delay');
    this.delay = this.track(context.createDelay(MAX_DELAY_SECONDS));
    this.feedback = this.track(context.createGain());
    this.dry = this.track(context.createGain());
    this.wet = this.track(context.createGain());
    this.inner.connect(this.dry);
    this.inner.connect(this.delay);
    this.delay.connect(this.wet);
    this.delay.connect(this.feedback);
    this.feedback.connect(this.delay);
    this.dry.connect(this.output);
    this.wet.connect(this.output);
  }

  protected applyParams(params: Record<string, number>): void {
    const mix = params['mix'];
    setAudioParam(this.delay.delayTime, Math.min(MAX_DELAY_SECONDS, params['time'] / 1000), this.context);
    setAudioParam(this.feedback.gain, Math.min(MAX_FEEDBACK, Math.max(0, params['feedback'])), this.context);
    setAudioParam(this.dry.gain, Math.cos((mix * Math.PI) / 2), this.context);
    setAudioParam(this.wet.gain, Math.sin((mix * Math.PI) / 2), this.context);
  }
}
