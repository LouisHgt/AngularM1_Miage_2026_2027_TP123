import { MAX_RENDER_WIDTH, renderSize, unwrapModule } from './visualizer';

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
