import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EQ_BANDS } from '../../shared/audio/effects/eq-effect';
import { EqBandChange, EqCurveComponent } from './eq-curve';

describe('EqCurveComponent', () => {
  let fixture: ComponentFixture<EqCurveComponent>;
  let changes: EqBandChange[];

  beforeEach(async () => {
    fixture = TestBed.createComponent(EqCurveComponent);
    fixture.componentRef.setInput('gains', { b1k: 3 });
    changes = [];
    fixture.componentInstance.bandChange.subscribe((change) => changes.push(change));
    await fixture.whenStable();
  });

  const handles = () => [...fixture.nativeElement.querySelectorAll('.handle')] as SVGCircleElement[];
  const handle = (key: string) => handles()[EQ_BANDS.findIndex((band) => band.key === key)];

  it('affiche une poignée accessible par bande', () => {
    expect(handles()).toHaveLength(EQ_BANDS.length);
    expect(handle('b1k').getAttribute('aria-label')).toBe('Bande 1 kHz');
    expect(handle('b1k').getAttribute('aria-valuetext')).toBe('1 kHz : +3 dB');
  });

  it('une bande relevée a sa poignée plus haut que la ligne du zéro', () => {
    const y = (key: string) => Number(handle(key).getAttribute('cy'));
    expect(y('b1k')).toBeLessThan(y('b400'));
    expect(y('b400')).toBeCloseTo(fixture.componentInstance.zeroY);
  });

  it('les flèches changent le gain d’un demi-décibel, Retour arrière remet à zéro', () => {
    handle('b1k').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    handle('b1k').dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace' }));
    handle('b60').dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
    expect(changes).toEqual([
      { key: 'b1k', value: 3.5 },
      { key: 'b1k', value: 0 },
      { key: 'b60', value: 12 },
    ]);
  });

  it('glisser une poignée vers le haut augmente le gain', () => {
    const svg = fixture.nativeElement.querySelector('svg') as SVGSVGElement;
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({ top: 0, height: 180 } as DOMRect);
    const target = handle('b400');
    target.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: 84 }));
    target.dispatchEvent(new PointerEvent('pointermove', { clientY: 20 }));
    target.dispatchEvent(new PointerEvent('pointerup'));
    expect(changes).toHaveLength(1);
    expect(changes[0].key).toBe('b400');
    expect(changes[0].value).toBeGreaterThan(9);
  });

  it('la courbe passe au-dessus du zéro autour de 1 kHz', () => {
    const points = fixture.componentInstance
      .curvePath()
      .split(/[ML]/)
      .filter(Boolean)
      .map((point) => point.trim().split(' ').map(Number));
    expect(points).toHaveLength(160);
    const handleX = Number(handle('b1k').getAttribute('cx'));
    const nearest = points.reduce((best, point) => (Math.abs(point[0] - handleX) < Math.abs(best[0] - handleX) ? point : best));
    expect(nearest[1]).toBeLessThan(fixture.componentInstance.zeroY - 10);
  });
});
