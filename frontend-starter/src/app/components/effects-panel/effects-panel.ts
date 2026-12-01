import { Component, computed, inject, input, output, signal } from '@angular/core';
import { ADDABLE_EFFECTS, EFFECT_DEFINITIONS, formatParam } from '../../shared/audio/effect-definitions';
import { EffectParamSpec, EffectState, EffectType } from '../../shared/models/audio-effect.model';
import { StudioStore } from '../../shared/services/studio.store';
import { EqBandChange, EqCurveComponent } from '../eq-curve/eq-curve';
import { KnobComponent } from '../knob/knob';

/**
 * Chaîne d'effets d'une piste (mission A3) : l'EQ graphique en premier, puis les
 * effets ajoutés, dans l'ordre où le son les traverse.
 */
@Component({
  selector: 'app-effects-panel',
  imports: [KnobComponent, EqCurveComponent],
  templateUrl: './effects-panel.html',
  styleUrl: './effects-panel.css',
})
export class EffectsPanelComponent {
  private readonly studio = inject(StudioStore);

  readonly trackId = input.required<string>();
  readonly trackName = input.required<string>();
  readonly closed = output<void>();

  /** `trackEffects` lit le Signal `effects` du store : la chaîne se met à jour toute seule. */
  readonly chain = computed(() => this.studio.trackEffects(this.trackId()));
  readonly addable = ADDABLE_EFFECTS.map((type) => ({ type, label: EFFECT_DEFINITIONS[type].label }));
  readonly toAdd = signal<EffectType>('filter');

  definition(effect: EffectState) {
    return EFFECT_DEFINITIONS[effect.type];
  }

  /**
   * Nom de l'effet dans les libellés accessibles : « Reverb », ou « Reverb 2 » si
   * la chaîne contient plusieurs effets du même type (sinon deux boutons
   * « Retirer Reverb » seraient impossibles à distinguer).
   */
  effectName(effect: EffectState): string {
    const label = this.definition(effect).label;
    const sameType = this.chain().filter((item) => item.type === effect.type);
    return sameType.length > 1 ? `${label} ${sameType.indexOf(effect) + 1}` : label;
  }

  formatter(spec: EffectParamSpec): (value: number) => string {
    return (value) => formatParam(spec.unit, value);
  }

  canMove(index: number, direction: -1 | 1): boolean {
    const chain = this.chain();
    const target = index + direction;
    return chain[index].type !== 'eq' && target > 0 && target < chain.length;
  }

  add(): void {
    this.studio.addEffect(this.trackId(), this.toAdd());
  }

  remove(effect: EffectState): void {
    this.studio.removeEffect(this.trackId(), effect.id);
  }

  move(effect: EffectState, direction: -1 | 1): void {
    this.studio.moveEffect(this.trackId(), effect.id, direction);
  }

  toggleBypass(effect: EffectState): void {
    this.studio.toggleEffectBypass(this.trackId(), effect.id);
  }

  reset(effect: EffectState): void {
    this.studio.resetEffect(this.trackId(), effect.id);
  }

  setParam(effect: EffectState, key: string, value: number): void {
    this.studio.setEffectParam(this.trackId(), effect.id, key, value);
  }

  setBand(effect: EffectState, change: EqBandChange): void {
    this.setParam(effect, change.key, change.value);
  }
}
