import { InjectionToken } from '@angular/core';

/** Changement programmé sur un nœud Signalsmith Stretch (voir le README de la bibliothèque). */
export interface StretchSchedule {
  /** Instant de l'horloge audio où le changement s'applique. */
  output?: number;
  /**
   * Les changements programmés à partir de cet instant sont remplacés (par défaut :
   * maintenant). Pour un départ futur, on passe la même valeur que `output` : sinon
   * l'arrêt de la lecture précédente, programmé maintenant, serait effacé.
   */
  outputTime?: number;
  active?: boolean;
  /** Position dans les échantillons, en secondes. */
  input?: number;
  rate?: number;
  semitones?: number;
  /** Boucle désactivée si `loopStart === loopEnd`. */
  loopStart?: number;
  loopEnd?: number;
}

/**
 * Nœud `AudioWorklet` de Signalsmith Stretch. Il garde sa propre copie des
 * échantillons et les joue lui-même : il remplace l'`AudioBufferSourceNode`
 * quand la vitesse ou la tonalité changent (mission A5).
 */
export interface StretchNode extends AudioNode {
  schedule(change: StretchSchedule): Promise<unknown>;
  stop(when?: number): Promise<unknown>;
  addBuffers(channels: Float32Array[]): Promise<number>;
  dropBuffers(): Promise<unknown>;
  /** Retard du traitement, en secondes : on programme le départ au moins aussi loin. */
  latency(): Promise<number>;
}

export type StretchFactory = (context: BaseAudioContext) => Promise<StretchNode>;

/**
 * Fabrique des nœuds Stretch. La bibliothèque (WASM, ~110 Ko) n'est chargée qu'au
 * premier changement de vitesse ou de tonalité. Les tests fournissent une fausse fabrique.
 */
export const STRETCH_FACTORY = new InjectionToken<StretchFactory>('STRETCH_FACTORY', {
  providedIn: 'root',
  factory: () => async (context) => {
    const { default: SignalsmithStretch } = await import('signalsmith-stretch');
    return SignalsmithStretch(context);
  },
});

export const MIN_RATE = 0.5;
export const MAX_RATE = 1.5;
export const MAX_SEMITONES = 12;
