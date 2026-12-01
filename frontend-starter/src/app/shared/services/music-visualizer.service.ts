import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { MilkdropVisualizer, VISUALIZER_LOADER, VisualizerLibrary, WEBGL2_SUPPORT, renderSize } from '../audio/visualizer';
import { startAnimationLoop } from '../utils/animation-loop';
import { AudioContextService } from './audio-context.service';
import { LiveInputService } from './live-input.service';
import { PlaybackEngineService } from './playback-engine.service';

export type VisualizerStatus = 'off' | 'loading' | 'on' | 'unsupported' | 'error';

/** Durée du fondu d'un preset à l'autre, en secondes. */
export const PRESET_BLEND_SECONDS = 2.5;
/** Changement automatique de preset pendant la lecture, toutes les… (ms). */
export const AUTO_CYCLE_MS = 25_000;

/**
 * À l'arrêt, le visuel dessine encore ce temps (ms) avant de se figer : à
 * l'ouverture ou après un redimensionnement, il a ainsi le temps de s'installer
 * au lieu de rester noir (beaucoup de presets se construisent image après image).
 */
export const SETTLE_MS = 1500;

const STORAGE_KEY = 'webjam.visualizer';

/**
 * Fond animé du studio (bonus) : un visualiseur MilkDrop (butterchurn, WebGL 2)
 * qui écoute le bus master du moteur de lecture, comme les vu-mètres de B3. Il
 * voit donc le mix final, entrée live comprise quand son écoute est ouverte.
 *
 * Le service possède le visualiseur et sa boucle d'animation ; le composant ne
 * fait que lui prêter un canvas (`attach`) et le reprendre (`detach`).
 */
@Injectable({ providedIn: 'root' })
export class MusicVisualizerService {
  private readonly engine = inject(PlaybackEngineService);
  private readonly live = inject(LiveInputService);
  private readonly audioContext = inject(AudioContextService);
  private readonly load = inject(VISUALIZER_LOADER);
  private readonly supportsWebGl2 = inject(WEBGL2_SUPPORT);

  /** Choix de l'utilisateur, retenu d'une visite à l'autre. */
  readonly enabled = signal(readStoredFlag());
  readonly status = signal<VisualizerStatus>('off');
  readonly error = signal('');
  readonly presetNames = signal<string[]>([]);
  readonly presetIndex = signal(0);
  readonly presetName = computed(() => this.presetNames()[this.presetIndex()] ?? '');
  /** Change de preset tout seul pendant la lecture (coupé si l'utilisateur limite les animations). */
  readonly autoCycle = signal(!prefersReducedMotion());
  /**
   * Vrai quand du son passe : le morceau joue, ou l'entrée live est ouverte avec
   * son écoute. Sinon le visuel se fige sur sa dernière image, comme le son.
   */
  readonly playing = computed(
    () => this.engine.isPlaying() || (this.live.status() === 'on' && this.live.monitoring()),
  );
  /** Le visuel occupe tout l'écran (Échap pour sortir). */
  readonly fullscreen = signal(false);

  private library: VisualizerLibrary | null = null;
  private visualizer = signal<MilkdropVisualizer | null>(null);
  private canvas: HTMLCanvasElement | null = null;
  private connected: AudioNode | null = null;
  private stopLoop: () => void = () => undefined;
  private renderedSize = '';
  private lastSwitch = 0;
  private lastFrame = 0;
  /** À l'arrêt, on dessine encore jusqu'à cet instant (horloge des images)… */
  private renderUntil = 0;
  /** …prolongé de cette durée (ms) à la prochaine image. */
  private wakeFor = 0;
  /** Incrémenté à chaque attach/detach : un chargement arrivé en retard est ignoré. */
  private generation = 0;

  constructor() {
    // Suit le bus master : il n'existe qu'après la première lecture, et peut changer.
    effect(() => {
      const visualizer = this.visualizer();
      const output = this.engine.output();
      untracked(() => this.connect(visualizer, output));
    });
  }

  toggle(): void {
    this.enabled.update((value) => !value);
    storeFlag(this.enabled());
  }

  toggleAutoCycle(): void {
    this.autoCycle.update((value) => !value);
  }

  next(): void {
    this.selectPreset(this.presetIndex() + 1);
  }

  previous(): void {
    this.selectPreset(this.presetIndex() - 1);
  }

  /**
   * Plein écran sur le visuel seul : l'élément qui contient le canvas (le
   * composant), pour garder ses commandes par-dessus.
   */
  toggleFullscreen(): void {
    if (typeof document === 'undefined') {
      return;
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen?.();
      return;
    }
    this.canvas?.parentElement?.requestFullscreen?.().catch(() => undefined);
  }

  /** Appelé à chaque changement de plein écran du document. */
  syncFullscreen(): void {
    const target = this.canvas?.parentElement ?? null;
    this.fullscreen.set(!!target && typeof document !== 'undefined' && document.fullscreenElement === target);
  }

  /** Prête un canvas au visualiseur : charge la bibliothèque si besoin et lance l'animation. */
  async attach(canvas: HTMLCanvasElement): Promise<void> {
    this.detach();
    const generation = ++this.generation;
    this.canvas = canvas;
    if (!this.supportsWebGl2()) {
      this.status.set('unsupported');
      this.error.set('Ce navigateur ne sait pas faire de WebGL 2 : le fond animé est indisponible.');
      return;
    }
    this.status.set('loading');
    this.error.set('');
    try {
      this.library ??= await this.load();
      if (generation !== this.generation) {
        return; // Canvas repris pendant le chargement.
      }
      const names = Object.keys(this.library.presets);
      if (names.length === 0) {
        throw new Error('Aucun preset de visualisation.');
      }
      this.presetNames.set(names);
      if (this.presetIndex() >= names.length) {
        this.presetIndex.set(0);
      }
      const size = this.canvasSize(canvas);
      const visualizer = this.library.create(this.audioContext.getOrCreate(), canvas, size.width, size.height);
      this.renderedSize = `${size.width}x${size.height}`;
      visualizer.loadPreset(this.library.presets[names[this.presetIndex()]], 0);
      this.visualizer.set(visualizer);
      this.lastSwitch = 0;
      this.lastFrame = 0;
      this.renderUntil = 0;
      this.wakeFor = SETTLE_MS;
      this.stopLoop = startAnimationLoop((now) => this.frame(visualizer, now));
      this.status.set('on');
    } catch (loadError) {
      if (generation !== this.generation) {
        return;
      }
      console.error('[MusicVisualizer] Visualiseur indisponible', loadError);
      this.status.set('error');
      this.error.set('Le fond animé n’a pas pu démarrer.');
      this.release();
    }
  }

  /** Reprend le canvas : arrête l'animation, débranche le son et libère le contexte WebGL. */
  detach(): void {
    this.generation++;
    if (this.fullscreen() && typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen?.();
    }
    this.release();
    this.fullscreen.set(false);
    this.status.set('off');
  }

  private release(): void {
    this.stopLoop();
    this.stopLoop = () => undefined;
    const visualizer = this.visualizer();
    if (visualizer && this.connected) {
      try {
        visualizer.disconnectAudio(this.connected);
      } catch {
        // Déjà débranché.
      }
    }
    this.connected = null;
    this.visualizer.set(null);
    // Un contexte WebGL non libéré compte dans la limite du navigateur (environ 16).
    this.canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas = null;
    this.renderedSize = '';
  }

  private selectPreset(index: number): void {
    const names = this.presetNames();
    if (names.length === 0) {
      return;
    }
    const wrapped = ((index % names.length) + names.length) % names.length;
    this.presetIndex.set(wrapped);
    this.lastSwitch = 0;
    // À l'arrêt, on dessine le temps du fondu pour montrer le nouveau visuel, puis on refige.
    this.wakeFor = Math.max(this.wakeFor, PRESET_BLEND_SECONDS * 1000 + 300);
    const visualizer = this.visualizer();
    if (visualizer && this.library) {
      visualizer.loadPreset(this.library.presets[names[wrapped]], PRESET_BLEND_SECONDS);
    }
  }

  private connect(visualizer: MilkdropVisualizer | null, output: AudioNode | null): void {
    if (!visualizer || output === this.connected) {
      return;
    }
    if (this.connected) {
      try {
        visualizer.disconnectAudio(this.connected);
      } catch {
        // L'ancien bus a déjà été débranché par le moteur.
      }
    }
    this.connected = output;
    if (output) {
      visualizer.connectAudio(output);
    }
  }

  /**
   * Une image : suit la taille du canvas, change de preset si c'est l'heure, dessine.
   * Sans son, on ne dessine plus (sauf le temps de s'installer) : le canvas garde
   * sa dernière image, et la carte graphique se repose.
   */
  private frame(visualizer: MilkdropVisualizer, now: number): void {
    const canvas = this.canvas;
    if (!canvas) {
      return;
    }
    const delta = this.lastFrame ? now - this.lastFrame : 0;
    this.lastFrame = now;
    const size = this.canvasSize(canvas);
    const key = `${size.width}x${size.height}`;
    if (key !== this.renderedSize) {
      // Redimensionner un canvas l'efface : il faut redessiner, même à l'arrêt.
      canvas.width = size.width;
      canvas.height = size.height;
      visualizer.setRendererSize(size.width, size.height);
      this.renderedSize = key;
      this.wakeFor = Math.max(this.wakeFor, SETTLE_MS);
    }
    if (this.wakeFor > 0) {
      this.renderUntil = Math.max(this.renderUntil, now + this.wakeFor);
      this.wakeFor = 0;
    }

    if (!this.playing()) {
      // Le temps passé à l'arrêt ne compte pas pour le changement automatique.
      if (this.lastSwitch !== 0) {
        this.lastSwitch += delta;
      }
      if (now < this.renderUntil) {
        visualizer.render();
      }
      return;
    }

    // Le son joue : on dessine à chaque image, et la pause figera tout de suite.
    this.renderUntil = 0;
    if (this.lastSwitch === 0) {
      this.lastSwitch = now;
    } else if (this.autoCycle() && now - this.lastSwitch >= AUTO_CYCLE_MS) {
      this.next();
      this.lastSwitch = now;
    }
    visualizer.render();
  }

  private canvasSize(canvas: HTMLCanvasElement): { width: number; height: number } {
    const pixelRatio = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    return renderSize(canvas.clientWidth || canvas.width, canvas.clientHeight || canvas.height, pixelRatio);
  }
}

function readStoredFlag(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY) === 'on';
  } catch {
    return false;
  }
}

function storeFlag(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // Stockage refusé (navigation privée) : le choix vaut pour cette visite.
  }
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
