import { ComponentFixture, TestBed } from '@angular/core/testing';
import { METER_COLORS } from '../../shared/utils/studio-theme';
import { LevelSource, METER_FLOOR_DB, StereoLevels } from '../../shared/models/audio-levels.model';
import { CLIP_LED_MS, VuMeterComponent } from './vu-meter';

/** Faux contexte 2D : retient la couleur et la position de chaque rectangle. */
function recordingContext() {
  const rects: { color: string; x: number; y: number; width: number; height: number }[] = [];
  return {
    rects,
    fillStyle: '',
    clearRect: () => rects.splice(0),
    fillRect(x: number, y: number, width: number, height: number) {
      rects.push({ color: this.fillStyle, x, y, width, height });
    },
  };
}

const level = (rms: number, peak: number): StereoLevels => ({ left: { rms, peak }, right: { rms, peak } });

describe('VuMeterComponent', () => {
  let fixture: ComponentFixture<VuMeterComponent>;
  let component: VuMeterComponent;
  let current: StereoLevels;
  let source: LevelSource;
  let context: ReturnType<typeof recordingContext>;
  let raf: ReturnType<typeof vi.fn>;
  let caf: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    raf = vi.fn(() => 42);
    caf = vi.fn();
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', caf);
    context = recordingContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as unknown as CanvasRenderingContext2D,
    );
    current = level(METER_FLOOR_DB, METER_FLOOR_DB);
    source = { readLevels: vi.fn(() => current) };

    fixture = TestBed.createComponent(VuMeterComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('source', source);
    fixture.componentRef.setInput('label', 'Sortie');
    await fixture.whenStable();

    const canvas = fixture.nativeElement.querySelector('canvas') as HTMLCanvasElement;
    Object.defineProperty(canvas, 'clientWidth', { value: 120 });
    Object.defineProperty(canvas, 'clientHeight', { value: 28 });
  });

  afterEach(() => vi.unstubAllGlobals());

  /** Couleur du témoin de saturation du canal gauche (dernier rectangle de la ligne du haut). */
  const leftLed = () => context.rects.filter((rect) => rect.y === 0).at(-1)?.color;

  it('a un nom accessible qui dit ce qu’il mesure', () => {
    const meter = fixture.nativeElement.querySelector('[role="img"]') as HTMLElement;
    expect(meter.getAttribute('aria-label')).toContain('Vu-mètre stéréo, Sortie');
  });

  it('démarre une boucle d’animation et l’arrête à la destruction', () => {
    expect(raf).toHaveBeenCalled();
    fixture.destroy();
    expect(caf).toHaveBeenCalledWith(42);
  });

  it('lit la source à chaque image : la barre monte d’un coup, puis redescend doucement', () => {
    current = level(-12, -6);
    component.frame(1000);
    expect(source.readLevels).toHaveBeenCalled();
    expect(component.channelState(0).shown).toBe(-12);

    current = level(METER_FLOOR_DB, METER_FLOOR_DB);
    component.frame(1100);
    const shown = component.channelState(0).shown;
    expect(shown).toBeLessThan(-12);
    expect(shown).toBeGreaterThan(METER_FLOOR_DB);
  });

  it('garde le trait de crête au plus fort récent', () => {
    current = level(-20, -3);
    component.frame(1000);
    current = level(-20, -15);
    component.frame(1200);
    expect(component.channelState(0).hold.db).toBe(-3);
  });

  it('allume le témoin de saturation à 0 dBFS, puis l’éteint après un moment', () => {
    current = level(-6, -1);
    component.frame(1000);
    const off = leftLed();

    current = level(-3, 0.5);
    component.frame(2000);
    const lit = leftLed();
    expect(lit).not.toBe(off);

    current = level(-6, -1);
    component.frame(2000 + CLIP_LED_MS + 1);
    expect(leftLed()).toBe(off);
  });

  it('dessine une barre plus longue pour un son plus fort', () => {
    const levelWidth = () =>
      context.rects
        .filter((rect) => rect.y === 0 && rect.x < 100 && rect.color !== METER_COLORS.track && rect.color !== METER_COLORS.peak)
        .reduce((total, rect) => total + rect.width, 0);

    current = level(-40, -40);
    component.frame(1000);
    const quiet = levelWidth();
    current = level(-6, -6);
    component.frame(1016);
    expect(levelWidth()).toBeGreaterThan(quiet);
  });
});
