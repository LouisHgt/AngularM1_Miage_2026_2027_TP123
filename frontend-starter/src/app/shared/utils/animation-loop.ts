/**
 * Appelle `frame` à chaque image de l'écran (`requestAnimationFrame`) jusqu'à
 * l'appel de la fonction renvoyée. Le navigateur suspend lui-même la boucle quand
 * l'onglet est caché. Sans `requestAnimationFrame` (rendu serveur), rien ne se passe.
 */
export function startAnimationLoop(frame: (now: number) => void): () => void {
  if (typeof requestAnimationFrame !== 'function') {
    return () => undefined;
  }
  let handle = 0;
  let running = true;
  const step = (now: number): void => {
    if (!running) {
      return;
    }
    frame(now);
    handle = requestAnimationFrame(step);
  };
  handle = requestAnimationFrame(step);
  return () => {
    running = false;
    cancelAnimationFrame(handle);
  };
}

/**
 * Ajuste la taille interne d'un canvas à sa taille affichée (écrans haute densité
 * compris). Ne touche à rien si elle n'a pas changé : redimensionner un canvas
 * l'efface et coûte cher à chaque image.
 */
export function fitCanvas(canvas: HTMLCanvasElement): { width: number; height: number } {
  const pixelRatio = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  const width = Math.max(1, Math.round(canvas.clientWidth * pixelRatio));
  const height = Math.max(1, Math.round(canvas.clientHeight * pixelRatio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return { width, height };
}
