import { InjectionToken } from '@angular/core';

/** Preset MilkDrop au format de butterchurn (équations et shaders) : on ne fait que le transmettre. */
export type MilkdropPreset = object;

/** Partie de l'API de butterchurn utilisée par le studio. */
export interface MilkdropVisualizer {
  connectAudio(node: AudioNode): void;
  disconnectAudio(node: AudioNode): void;
  /** `blendTime` : durée du fondu vers le nouveau preset, en secondes. */
  loadPreset(preset: MilkdropPreset, blendTime?: number): void;
  setRendererSize(width: number, height: number): void;
  render(): void;
  /** Au repos (aucun son) : garde le visuel calme, voir `calmWhenSilent`. */
  setResting(resting: boolean): void;
}

/** Visualiseur tel que butterchurn le crée, sans `setResting`. */
export type ButterchurnVisualizer = Omit<MilkdropVisualizer, 'setResting'>;

/** Niveaux sonores internes de butterchurn (graves, médiums, aigus). */
export interface AudioLevelsState {
  val: Float32Array;
  att: Float32Array;
  longAvg: Float32Array;
  updateAudioLevels(fps: number, frame: number): void;
}

/** Sous ce niveau moyen, butterchurn considère qu'il n'a encore rien entendu. */
const HEARD_THRESHOLD = 0.001;

/**
 * Garde le visuel calme pendant le silence. Butterchurn divise le niveau du moment
 * par une moyenne à long terme ; en silence, cette moyenne s'éteint en une vingtaine
 * de secondes, passe sous 0,001, et butterchurn force alors les niveaux à 1 (« volume
 * normal ») : le visuel repartait d'un coup alors que rien ne jouait.
 *
 * Au repos, on ne met donc plus les niveaux à jour : ils restent à zéro (visuel calme)
 * et la moyenne garde sa valeur d'avant la pause, pour une reprise sans à-coup. Tant
 * que rien n'a jamais été entendu, butterchurn s'adapte vite (comme à son démarrage).
 */
export function calmWhenSilent(visualizer: ButterchurnVisualizer, levels: AudioLevelsState | null): MilkdropVisualizer {
  let resting = false;
  if (levels) {
    const update = levels.updateAudioLevels.bind(levels);
    levels.updateAudioLevels = (fps, frame) => {
      if (resting) {
        levels.val.fill(0);
        levels.att.fill(0);
        return;
      }
      const neverHeard = levels.longAvg.every((value) => value < HEARD_THRESHOLD);
      update(fps, neverHeard ? 0 : frame);
    };
  }
  return {
    connectAudio: (node) => visualizer.connectAudio(node),
    disconnectAudio: (node) => visualizer.disconnectAudio(node),
    loadPreset: (preset, blendTime) => visualizer.loadPreset(preset, blendTime),
    setRendererSize: (width, height) => visualizer.setRendererSize(width, height),
    render: () => visualizer.render(),
    setResting: (value) => {
      resting = value;
    },
  };
}

/** Niveaux internes d'un visualiseur butterchurn, s'ils ont la forme attendue. */
export function audioLevelsOf(visualizer: unknown): AudioLevelsState | null {
  const levels = (visualizer as { renderer?: { audioLevels?: unknown } } | null)?.renderer?.audioLevels;
  const candidate = levels as Partial<AudioLevelsState> | undefined;
  return candidate &&
    candidate.val instanceof Float32Array &&
    candidate.att instanceof Float32Array &&
    candidate.longAvg instanceof Float32Array &&
    typeof candidate.updateAudioLevels === 'function'
    ? (candidate as AudioLevelsState)
    : null;
}

export interface VisualizerLibrary {
  create(context: AudioContext, canvas: HTMLCanvasElement, width: number, height: number): MilkdropVisualizer;
  /** Presets proposés, par nom. */
  presets: Readonly<Record<string, MilkdropPreset>>;
}

export type VisualizerLoader = () => Promise<VisualizerLibrary>;

interface ButterchurnModule {
  createVisualizer(
    context: AudioContext,
    canvas: HTMLCanvasElement,
    options: { width: number; height: number; pixelRatio: number },
  ): ButterchurnVisualizer;
}

interface PresetPack {
  getPresets(): Record<string, MilkdropPreset>;
}

/**
 * Les deux bibliothèques sont des modules UMD : selon l'outil de build, l'objet
 * utile est le module lui-même, son `default`, ou le `default` de son `default`.
 */
export function unwrapModule<T>(module: unknown, isWanted: (value: unknown) => boolean): T {
  let current = module;
  for (let depth = 0; depth < 3 && current; depth++) {
    if (isWanted(current)) {
      return current as T;
    }
    current = (current as { default?: unknown }).default;
  }
  throw new Error('Bibliothèque de visualisation illisible.');
}

const hasFunction = (name: string) => (value: unknown) =>
  (typeof value === 'object' || typeof value === 'function') &&
  value !== null &&
  typeof (value as Record<string, unknown>)[name] === 'function';

/**
 * Charge butterchurn (≈ 700 Ko) et le pack de presets « minimal » (29 presets,
 * ≈ 190 Ko) au premier affichage du visuel seulement. Les tests fournissent un faux.
 */
export const VISUALIZER_LOADER = new InjectionToken<VisualizerLoader>('VISUALIZER_LOADER', {
  providedIn: 'root',
  factory: () => async () => {
    const [library, pack] = await Promise.all([
      import('butterchurn'),
      import('butterchurn-presets/lib/butterchurnPresetsMinimal.min.js'),
    ]);
    const butterchurn = unwrapModule<ButterchurnModule>(library, hasFunction('createVisualizer'));
    const presets = unwrapModule<PresetPack>(pack, hasFunction('getPresets')).getPresets();
    return {
      // pixelRatio 1 : la taille passée est déjà celle, en pixels réels, du canvas.
      create: (context, canvas, width, height) => {
        const visualizer = butterchurn.createVisualizer(context, canvas, { width, height, pixelRatio: 1 });
        return calmWhenSilent(visualizer, audioLevelsOf(visualizer));
      },
      presets,
    };
  },
});

/** Vrai si le navigateur sait faire du WebGL 2, indispensable à butterchurn. */
export type WebGlSupport = () => boolean;

export const WEBGL2_SUPPORT = new InjectionToken<WebGlSupport>('WEBGL2_SUPPORT', {
  providedIn: 'root',
  factory: () => () => {
    if (typeof document === 'undefined' || typeof WebGL2RenderingContext === 'undefined') {
      return false;
    }
    try {
      const probe = document.createElement('canvas').getContext('webgl2');
      probe?.getExtension('WEBGL_lose_context')?.loseContext();
      return !!probe;
    } catch {
      return false;
    }
  },
});

/** Largeur maximale du rendu, en pixels : au-delà, l'image est agrandie par le navigateur. */
export const MAX_RENDER_WIDTH = 1280;

/**
 * Taille du rendu pour un canvas affiché en `width` × `height` pixels CSS : la
 * densité de l'écran est prise en compte, mais le rendu est plafonné pour que
 * l'animation reste fluide sans voler de temps au son.
 */
export function renderSize(width: number, height: number, pixelRatio: number): { width: number; height: number } {
  const ratio = Math.max(0.1, pixelRatio || 1);
  const scale = Math.min(ratio, MAX_RENDER_WIDTH / Math.max(1, width));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
