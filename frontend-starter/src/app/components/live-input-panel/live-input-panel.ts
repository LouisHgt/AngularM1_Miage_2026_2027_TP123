import { Component, computed, inject, input, output } from '@angular/core';
import { EFFECT_DEFINITIONS } from '../../shared/audio/effect-definitions';
import { LIVE_INPUT_ID } from '../../shared/models/live-input.model';
import { LiveInputService, MAX_INPUT_GAIN, MAX_MONITOR_VOLUME } from '../../shared/services/live-input.service';
import { RecordingService } from '../../shared/services/recording.service';
import { Take } from '../../shared/models/recording.model';
import { StudioStore } from '../../shared/services/studio.store';
import { formatVolume } from '../../shared/utils/mixer-format';
import { KnobComponent } from '../knob/knob';
import { VuMeterComponent } from '../vu-meter/vu-meter';

/**
 * Zone « Entrée live » du studio (mission B4) : activer l'entrée, choisir la carte
 * son ou le micro, régler le gain en regardant le vu-mètre d'entrée, écouter en
 * direct, et ouvrir la chaîne d'effets d'entrée dans le rack.
 *
 * Enregistrement (mission B5) : REC, choix « avec effets » ou « son brut », et la
 * liste des prises, à envoyer à la bibliothèque ou à retirer.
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

  readonly recording = inject(RecordingService);

  /** Vrai quand le rack montre la chaîne d'entrée. */
  readonly effectsOpen = input(false);
  /** Titre du morceau : il nomme les prises envoyées à la bibliothèque. */
  readonly songTitle = input('Studio');
  readonly toggleEffects = output<void>();

  /**
   * La prise est calée sur le morceau à 100 % et sans boucle : à une autre vitesse,
   * ou si la boucle revient en arrière, elle ne tombera plus en place à la relecture.
   */
  readonly placementWarning = computed(() => {
    const { playbackRate, loopEnabled, loop } = this.studio.mixer();
    if (playbackRate !== 1) {
      return 'Vitesse différente de 100 % : la prise ne sera pas calée sur le morceau à la relecture.';
    }
    if (loopEnabled && loop) {
      return 'Boucle active : seul le premier passage de la prise sera calé sur le morceau.';
    }
    return '';
  });

  setSource(value: string): void {
    this.recording.setSource(value === 'dry' ? 'dry' : 'wet');
  }

  toggleRecording(): void {
    void this.recording.toggle();
  }

  saveTake(take: Take): void {
    this.recording.saveTake(take.id, this.songTitle());
  }

  formatDuration(seconds: number): string {
    const total = Math.max(0, Math.floor(seconds));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }

  saveLabel(take: Take): string {
    switch (take.save) {
      case 'saving':
        return `Envoi… ${take.progress} %`;
      case 'saved':
        return '✓ Dans la bibliothèque';
      default:
        return '⤓ Bibliothèque';
    }
  }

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
