import { Injectable, inject } from '@angular/core';
import { StereoAnalyser } from '../audio/stereo-analyser';
import { LevelSource, SILENT_LEVELS, SpectrumSource, StereoLevels } from '../models/audio-levels.model';
import { PlaybackEngineService } from './playback-engine.service';

/**
 * Niveaux et spectre de la sortie du studio (mission B3), lus sur le bus master
 * du moteur de lecture : on voit donc le mix après volumes, mute, solo, effets et
 * volume général.
 *
 * L'analyseur est créé au premier affichage qui suit la création du bus master (le
 * moteur ne le crée qu'à la première lecture), puis recréé si le moteur change de
 * bus. Avant cela, les vu-mètres restent au repos.
 */
@Injectable({ providedIn: 'root' })
export class OutputAnalysisService implements LevelSource, SpectrumSource {
  private readonly engine = inject(PlaybackEngineService);
  private analyser: StereoAnalyser | null = null;
  private analysed: AudioNode | null = null;

  readLevels(): StereoLevels {
    return this.current()?.readLevels() ?? SILENT_LEVELS;
  }

  readSpectrum(bandCount: number): number[] {
    return this.current()?.readSpectrum(bandCount) ?? Array.from({ length: bandCount }, () => 0);
  }

  private current(): StereoAnalyser | null {
    const output = this.engine.output();
    if (output !== this.analysed) {
      this.analyser?.dispose();
      this.analyser = null;
      if (output) {
        this.analyser = new StereoAnalyser(output.context);
        this.analyser.attach(output);
      }
      this.analysed = output;
    }
    return this.analyser;
  }
}
