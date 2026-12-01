/** Effets disponibles. L'EQ est toujours le premier de la chaîne d'une piste. */
export type EffectType = 'eq' | 'filter' | 'compressor' | 'reverb' | 'distortion' | 'delay';

/** Unité d'affichage d'un paramètre. */
export type EffectParamUnit = 'Hz' | 'dB' | '%' | 'ms' | 's' | 'ratio' | 'q';

/** Description d'un paramètre réglable : sert à l'interface (boutons) et aux bornes. */
export interface EffectParamSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit: EffectParamUnit;
  /** Bouton rotatif sur une échelle logarithmique (fréquences). */
  logarithmic?: boolean;
}

/** État d'un effet dans la chaîne d'une piste : c'est ce qui est rangé dans le store. */
export interface EffectState {
  id: string;
  type: EffectType;
  /** Effet contourné : le son passe sans traitement. */
  bypass: boolean;
  params: Record<string, number>;
}

/**
 * Effet audio branché dans le graphe Web Audio. Chaque effet expose un nœud
 * d'entrée et un nœud de sortie : les effets se chaînent donc tous de la même
 * façon (`précédent.output → effet.input`), quel que soit leur contenu.
 * Le même format sert à la chaîne d'entrée live (mission B4).
 */
export interface AudioEffect {
  readonly id: string;
  readonly type: EffectType;
  readonly input: AudioNode;
  readonly output: AudioNode;
  /** Applique les paramètres et le contournement, en direct. */
  update(params: Record<string, number>, bypass: boolean): void;
  /** Débranche tous les nœuds de l'effet. */
  dispose(): void;
}
