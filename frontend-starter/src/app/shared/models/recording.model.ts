/** État de l'enregistrement : au repos, en cours, ou en train de décoder la prise. */
export type RecordingStatus = 'idle' | 'recording' | 'processing';

/**
 * Ce qu'on enregistre (cahier des charges) : le son avec ses effets « imprimés »,
 * ou le son brut de l'instrument, sans les effets d'entrée.
 */
export type RecordingSource = 'wet' | 'dry';

/** Sauvegarde d'une prise dans la bibliothèque. */
export type TakeSaveStatus = 'unsaved' | 'saving' | 'saved' | 'error';

/** Prise enregistrée : une piste du studio, plus le fichier compressé à envoyer à la bibliothèque. */
export interface Take {
  /** Identifiant de la piste dans `StudioStore`. */
  id: string;
  name: string;
  /** Durée de la prise seule, en secondes. */
  duration: number;
  /** Position du morceau où la prise commence, latence déjà compensée (sans le décalage manuel). */
  startAt: number;
  /** Vitesse du morceau pendant l'enregistrement (1 = 100 %). */
  recordedRate: number;
  /** Décalage manuel, en millisecondes : négatif = plus tôt, positif = plus tard. */
  nudgeMs: number;
  source: RecordingSource;
  /** Fichier produit par `MediaRecorder` (WebM/Opus dans Chrome). */
  blob: Blob;
  save: TakeSaveStatus;
  /** Progression de l'envoi, de 0 à 100. */
  progress: number;
  error: string;
}
