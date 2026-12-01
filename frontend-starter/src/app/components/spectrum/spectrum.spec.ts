import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SpectrumSource } from '../../shared/models/audio-levels.model';
import { SPECTRUM_MARKS, SpectrumComponent } from './spectrum';

/** Faux contexte 2D : retient les rectangles dessinés avec le dégradé des barres. */
function recordingContext() {
  const gradient = { addColorStop: vi.fn() };
  const bars: { x: number; height: number }[] = [];
  const texts: string[] = [];
  return {
    bars,
    texts,
    gradient,
    fillStyle: '' as unknown,
    font: '',
    textAlign: '',
    textBaseline: '',
    clearRect: () => {
      bars.splice(0);
      texts.splice(0);
    },
    createLinearGradient: () => gradient,
    fillText: (text: string) => texts.push(text),
    fillRect(x: number, _y: number, _width: number, height: number) {
      if (this.fillStyle === gradient) {
        bars.push({ x, height });
      }
    },
  };
}

describe('SpectrumComponent', () => {
  let fixture: ComponentFixture<SpectrumComponent>;
  let component: SpectrumComponent;
  let values: number[];
  let source: SpectrumSource;
  let context: ReturnType<typeof recordingContext>;

  beforeEach(async () => {
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    context = recordingContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as unknown as CanvasRenderingContext2D,
    );
    values = [];
    source = { readSpectrum: vi.fn((count: number) => values.slice(0, count)) };

    fixture = TestBed.createComponent(SpectrumComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('source', source);
    fixture.componentRef.setInput('bands', 4);
    await fixture.whenStable();

    const canvas = fixture.nativeElement.querySelector('canvas') as HTMLCanvasElement;
    Object.defineProperty(canvas, 'clientWidth', { value: 200 });
    Object.defineProperty(canvas, 'clientHeight', { value: 50 });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('a un nom accessible qui explique la lecture', () => {
    const canvas = fixture.nativeElement.querySelector('canvas') as HTMLCanvasElement;
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.getAttribute('aria-label')).toBe(
      'Spectre de fréquences, Sortie : graves à gauche, aigus à droite',
    );
  });

  it('demande à la source le nombre de bandes voulu', () => {
    component.frame();
    expect(source.readSpectrum).toHaveBeenCalledWith(4);
  });

  it('dessine une barre par bande non nulle, de hauteur proportionnelle', () => {
    values = [0, 0.25, 1, 0.5];
    component.frame();
    expect(context.bars.map((bar) => bar.x)).toEqual([50, 100, 150]);
    const [quarter, full, half] = context.bars.map((bar) => bar.height);
    expect(full).toBeGreaterThan(half);
    expect(half).toBeGreaterThan(quarter);
    expect(full).toBe(2 * half);
  });

  it('borne les valeurs hors de 0 → 1', () => {
    values = [-1, 3, 0, 0];
    component.frame();
    expect(context.bars).toHaveLength(1);
  });

  it('écrit les repères de fréquence', () => {
    component.frame();
    expect(context.texts).toEqual(SPECTRUM_MARKS.map((mark) => mark.text));
  });
});
