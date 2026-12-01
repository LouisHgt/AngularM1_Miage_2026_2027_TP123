/** Types minimaux de `signalsmith-stretch` (la bibliothèque n'en fournit pas). */
declare module 'signalsmith-stretch' {
  const SignalsmithStretch: (
    context: BaseAudioContext,
    options?: AudioWorkletNodeOptions,
  ) => Promise<import('./stretch').StretchNode>;
  export default SignalsmithStretch;
}
