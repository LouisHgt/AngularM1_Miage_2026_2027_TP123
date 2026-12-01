import { AudioLevelsState, MAX_RENDER_WIDTH, audioLevelsOf, calmWhenSilent, renderSize, unwrapModule } from './visualizer';

describe('unwrapModule', () => {
  const library = { createVisualizer: () => undefined };
  const wanted = (value: unknown) => typeof (value as { createVisualizer?: unknown })?.createVisualizer === 'function';

  it('trouve la bibliothèque quel que soit l’emballage du module UMD', () => {
    expect(unwrapModule(library, wanted)).toBe(library);
    expect(unwrapModule({ default: library }, wanted)).toBe(library);
    expect(unwrapModule({ default: { default: library } }, wanted)).toBe(library);
  });

  it('refuse un module qui ne la contient pas', () => {
    expect(() => unwrapModule({ default: {} }, wanted)).toThrow('illisible');
  });
});

describe('renderSize', () => {
  it('tient compte de la densité de l’écran', () => {
    expect(renderSize(400, 200, 2)).toEqual({ width: 800, height: 400 });
  });

  it('plafonne la largeur du rendu en gardant les proportions', () => {
    expect(renderSize(1600, 400, 2)).toEqual({ width: MAX_RENDER_WIDTH, height: 320 });
  });

  it('ne descend jamais sous un pixel', () => {
    expect(renderSize(0, 0, 1)).toEqual({ width: 1, height: 1 });
  });
});

describe('calmWhenSilent', () => {
  /** Imite les niveaux de butterchurn : niveau = son du moment / moyenne à long terme. */
  function fakeLevels(sound: { value: number }): AudioLevelsState & { calls: number[] } {
    const levels = {
      val: new Float32Array(3),
      att: new Float32Array(3),
      longAvg: new Float32Array(3),
      calls: [] as number[],
      updateAudioLevels(_fps: number, frame: number) {
        levels.calls.push(frame);
        for (let band = 0; band < 3; band++) {
          levels.longAvg[band] = levels.longAvg[band] * 0.9 + sound.value * 0.1;
          levels.val[band] = levels.longAvg[band] < 0.001 ? 1 : sound.value / levels.longAvg[band];
          levels.att[band] = levels.val[band];
        }
      },
    };
    return levels;
  }
  const butterchurn = () => ({
    connectAudio: vi.fn(),
    disconnectAudio: vi.fn(),
    loadPreset: vi.fn(),
    setRendererSize: vi.fn(),
    render: vi.fn(),
  });

  it('au repos, garde les niveaux à zéro, même après un long silence', () => {
    const sound = { value: 100 };
    const levels = fakeLevels(sound);
    const visualizer = calmWhenSilent(butterchurn(), levels);
    for (let frame = 0; frame < 60; frame++) {
      levels.updateAudioLevels(60, frame); // musique
    }
    const average = levels.longAvg[0];

    sound.value = 0;
    visualizer.setResting(true);
    for (let frame = 0; frame < 5000; frame++) {
      levels.updateAudioLevels(60, frame); // longue pause : la moyenne se serait éteinte
    }
    expect([...levels.val]).toEqual([0, 0, 0]);
    expect([...levels.att]).toEqual([0, 0, 0]);
    expect(levels.longAvg[0]).toBe(average); // moyenne d'avant la pause, pour la reprise
  });

  it('à la reprise, repart de la moyenne d’avant la pause, sans à-coup', () => {
    const sound = { value: 100 };
    const levels = fakeLevels(sound);
    const visualizer = calmWhenSilent(butterchurn(), levels);
    for (let frame = 0; frame < 60; frame++) {
      levels.updateAudioLevels(60, frame);
    }
    visualizer.setResting(true);
    levels.updateAudioLevels(60, 60);
    visualizer.setResting(false);
    levels.updateAudioLevels(60, 61);
    expect(levels.val[0]).toBeCloseTo(1, 1); // même volume qu'avant : niveau normal
  });

  it('tant que rien n’a été entendu, laisse butterchurn s’adapter vite (comme à son démarrage)', () => {
    const levels = fakeLevels({ value: 0 });
    calmWhenSilent(butterchurn(), levels);
    levels.updateAudioLevels(60, 500);
    expect(levels.calls).toEqual([0]);
  });

  it('transmet le reste au visualiseur de butterchurn', () => {
    const inner = butterchurn();
    const visualizer = calmWhenSilent(inner, null);
    visualizer.render();
    visualizer.setRendererSize(10, 20);
    expect(inner.render).toHaveBeenCalled();
    expect(inner.setRendererSize).toHaveBeenCalledWith(10, 20);
  });
});

describe('audioLevelsOf', () => {
  it('trouve les niveaux internes de butterchurn, ou rien si leur forme a changé', () => {
    const audioLevels = {
      val: new Float32Array(3),
      att: new Float32Array(3),
      longAvg: new Float32Array(3),
      updateAudioLevels: () => undefined,
    };
    expect(audioLevelsOf({ renderer: { audioLevels } })).toBe(audioLevels);
    expect(audioLevelsOf({ renderer: { audioLevels: { val: [] } } })).toBeNull();
    expect(audioLevelsOf({})).toBeNull();
  });
});
