/**
 * Message clair pour un échec de `getUserMedia` (mission B4). Les noms d'erreur
 * sont ceux de la spécification Media Capture : le navigateur ne donne pas plus de détails.
 */
export function inputErrorMessage(error: unknown): string {
  const name = error instanceof DOMException || error instanceof Error ? error.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Accès à l’entrée audio refusé. Autorise le micro dans la barre d’adresse du navigateur (icône à gauche de l’URL), puis réessaie.';
    case 'SecurityError':
      return 'Le navigateur bloque la capture audio sur cette page. Elle n’est permise qu’en https ou sur localhost.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'Aucune entrée audio trouvée. Branche une carte son ou un micro, puis réessaie.';
    case 'OverconstrainedError':
      return 'L’entrée choisie n’est plus disponible. Choisis-en une autre dans la liste.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'L’entrée audio est déjà utilisée par une autre application, ou la carte son ne répond pas.';
    case 'AbortError':
      return 'L’ouverture de l’entrée audio a été interrompue. Réessaie.';
    default:
      return 'Impossible d’ouvrir l’entrée audio.';
  }
}
