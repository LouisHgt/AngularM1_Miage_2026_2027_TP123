/**
 * Identifiant de la chaîne d'effets de l'entrée live dans `StudioStore.effects`.
 * Elle est rangée comme celle d'une piste : le rack d'effets (A3) la modifie sans
 * savoir qu'il s'agit de l'entrée.
 */
export const LIVE_INPUT_ID = 'live-input';

/** État de l'entrée : coupée, en attente d'autorisation, active, ou en erreur. */
export type LiveInputStatus = 'off' | 'starting' | 'on' | 'error';

/** Entrée audio proposée dans le sélecteur (carte son, micro USB, micro intégré…). */
export interface InputDevice {
  id: string;
  label: string;
}
