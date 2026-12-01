import { Component, computed, inject, input, output } from '@angular/core';
import { EFFECT_DEFINITIONS } from '../../shared/audio/effect-definitions';
import { LIVE_INPUT_ID } from '../../shared/models/live-input.model';
import { LiveInputService, MAX_INPUT_GAIN, MAX_MONITOR_VOLUME } from '../../shared/services/live-input.service';
import { StudioStore } from '../../shared/services/studio.store';
import { formatVolume } from '../../shared/utils/mixer-format';
import { KnobComponent } from '../knob/knob';
import { VuMeterComponent } from '../vu-meter/vu-meter';

/**
 * Zone « Entrée live » du studio (mission B4) : activer l'entrée, choisir la carte
 * son ou le micro, régler le gain en regardant le vu-mètre d'entrée, écouter en
 * direct, et ouvrir la chaîne d'effets d'entrée dans le rack.
 */
@Component({
  selector: 'app-live-input-panel',
  imports: [KnobComponent, VuMeterComponent],
  templateUrl: './live-input-panel.html',
  styleUrl: './live-input-panel.css',
})
export class LiveInputPanelComponent {
  readonly live = inject(LiveInputService);
  private readonly studio = inject(StudioStore);

  /** Vrai quand le rack montre la chaîne d'entrée. */
  readonly effectsOpen = input(false);
  readonly toggleEffects = output<void>();

  readonly maxGain = MAX_INPUT_GAIN;
  readonly maxMonitor = MAX_MONITOR_VOLUME;
  readonly formatVolume = formatVolume;

  /** Effets actifs, dans l'ordre : « EQ graphique ▸ Distorsion ». */
  readonly activeEffects = computed(() => {
    const active = this.studio.trackEffects(LIVE_INPUT_ID).filter((effect) => !effect.bypass);
    return active.length > 0 ? active.map((effect) => EFFECT_DEFINITIONS[effect.type].label).join(' ▸ ') : 'aucun';
  });

  /** Les réglages restent affichés pendant un changement d'entrée, le temps de rouvrir le flux. */
  readonly isOn = computed(() => this.live.status() === 'on' || this.live.switching());
  readonly isStarting = computed(() => this.live.status() === 'starting');

  start(): void {
    void this.live.start();
  }

  selectDevice(deviceId: string): void {
    void this.live.selectDevice(deviceId);
  }
}
