/** Plancher d'affichage des vu-mètres : en dessous, on considère le canal silencieux. */
export const METER_FLOOR_DB = -60;

/** Niveau d'un canal, en dBFS (0 dB = pleine échelle numérique), jamais sous `METER_FLOOR_DB`. */
export interface ChannelLevel {
  /** Niveau moyen (RMS) : ce que l'oreille perçoit comme le volume. */
  rms: number;
  /** Échantillon le plus fort de la fenêtre : sert à repérer la saturation. */
  peak: number;
}

export interface StereoLevels {
  left: ChannelLevel;
  right: ChannelLevel;
}

export const SILENT_LEVELS: StereoLevels = {
  left: { rms: METER_FLOOR_DB, peak: METER_FLOOR_DB },
  right: { rms: METER_FLOOR_DB, peak: METER_FLOOR_DB },
};

/**
 * Ce qu'un vu-mètre lit à chaque image. La sortie du studio (B3) et, plus tard,
 * l'entrée live (B4) fournissent chacune la leur : le composant ne connaît pas le
 * graphe audio.
 */
export interface LevelSource {
  readLevels(): StereoLevels;
}

/** Ce qu'un analyseur de spectre lit à chaque image : une valeur de 0 à 1 par bande. */
export interface SpectrumSource {
  readSpectrum(bandCount: number): number[];
}
