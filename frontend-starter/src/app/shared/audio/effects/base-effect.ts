import { AudioEffect, EffectType } from '../../models/audio-effect.model';

/**
 * Base commune des effets : gère l'entrée, la sortie et le contournement.
 *
 * `input → inner → (traitement propre à l'effet) → output` quand l'effet est actif,
 * `input → output` quand il est contourné. Les sous-classes branchent leur
 * traitement entre `inner` et `output` dans leur constructeur.
 */
export abstract class BaseEffect implements AudioEffect {
  readonly input: GainNode;
  readonly output: GainNode;
  protected readonly inner: GainNode;
  private bypassed = false;
  protected readonly nodes: AudioNode[] = [];

  constructor(
    protected readonly context: BaseAudioContext,
    readonly id: string,
    readonly type: EffectType,
  ) {
    this.input = context.createGain();
    this.output = context.createGain();
    this.inner = context.createGain();
    this.input.connect(this.inner);
  }

  update(params: Record<string, number>, bypass: boolean): void {
    this.applyParams(params);
    if (bypass !== this.bypassed) {
      this.bypassed = bypass;
      this.input.disconnect();
      this.input.connect(bypass ? this.output : this.inner);
    }
  }

  dispose(): void {
    for (const node of [this.input, this.inner, ...this.nodes, this.output]) {
      node.disconnect();
    }
  }

  protected abstract applyParams(params: Record<string, number>): void;

  /** Enregistre un nœud interne pour qu'il soit débranché par `dispose()`. */
  protected track<T extends AudioNode>(node: T): T {
    this.nodes.push(node);
    return node;
  }
}
