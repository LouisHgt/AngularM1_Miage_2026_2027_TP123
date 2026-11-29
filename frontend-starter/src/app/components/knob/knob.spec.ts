import { ComponentFixture, TestBed } from '@angular/core/testing';
import { KnobComponent } from './knob';

describe('KnobComponent', () => {
  let fixture: ComponentFixture<KnobComponent>;
  let changes: number[];

  async function create(inputs: Record<string, unknown> = {}) {
    fixture = TestBed.createComponent(KnobComponent);
    fixture.componentRef.setInput('label', 'Volume');
    fixture.componentRef.setInput('value', 0.5);
    fixture.componentRef.setInput('step', 0.1);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    changes = [];
    fixture.componentInstance.value.subscribe((value) => changes.push(value));
    await fixture.whenStable();
  }

  const knob = () => fixture.nativeElement.querySelector('[role="slider"]') as HTMLElement;
  const key = (name: string) => knob().dispatchEvent(new KeyboardEvent('keydown', { key: name, cancelable: true }));

  it('expose sa valeur aux lecteurs d’écran', async () => {
    await create({ ariaLabel: 'Volume de Voix', format: (value: number) => `${value * 100} %` });
    expect(knob().getAttribute('aria-label')).toBe('Volume de Voix');
    expect(knob().getAttribute('aria-valuenow')).toBe('0.5');
    expect(knob().getAttribute('aria-valuemin')).toBe('0');
    expect(knob().getAttribute('aria-valuemax')).toBe('1');
    expect(knob().getAttribute('aria-valuetext')).toBe('50 %');
  });

  it('les flèches changent la valeur d’un pas, sans erreur d’arrondi', async () => {
    await create();
    key('ArrowUp');
    expect(changes.at(-1)).toBe(0.6);
    key('ArrowLeft');
    expect(changes.at(-1)).toBe(0.5);
  });

  it('Page haut avance de dix pas et reste dans les bornes', async () => {
    await create();
    key('PageUp');
    expect(changes.at(-1)).toBe(1);
    key('Home');
    expect(changes.at(-1)).toBe(0);
    key('End');
    expect(changes.at(-1)).toBe(1);
  });

  it('empêche le défilement de la page quand il gère la touche', async () => {
    await create();
    const event = new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true });
    knob().dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('le double-clic revient à la valeur par défaut', async () => {
    await create({ defaultValue: 1 });
    knob().dispatchEvent(new MouseEvent('dblclick'));
    expect(changes.at(-1)).toBe(1);
  });

  it('glisser vers le haut augmente la valeur', async () => {
    await create({ step: 0.01 });
    knob().dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: 200 }));
    knob().dispatchEvent(new PointerEvent('pointermove', { clientY: 120 }));
    knob().dispatchEvent(new PointerEvent('pointerup'));
    knob().dispatchEvent(new PointerEvent('pointermove', { clientY: 0 }));
    // 80 px sur 160 px = la moitié de la plage.
    expect(changes).toEqual([1]);
  });

  it('l’aiguille tourne de -135° (minimum) à +135° (maximum)', async () => {
    await create({ value: 0 });
    expect(fixture.componentInstance.angle()).toBe(-135);
    fixture.componentRef.setInput('value', 1);
    expect(fixture.componentInstance.angle()).toBe(135);
  });

  it('en mode bipolaire, l’arc part du centre', async () => {
    await create({ min: -1, max: 1, value: 0, bipolar: true });
    expect(fixture.componentInstance.valueArc()).toBe('');
    fixture.componentRef.setInput('value', 0.5);
    expect(fixture.componentInstance.valueArc()).not.toBe('');
  });

  describe('échelle logarithmique', () => {
    it('place 200 Hz au tiers de la course entre 20 Hz et 20 kHz', async () => {
      await create({ min: 20, max: 20000, step: 1, value: 200, logarithmic: true });
      expect(fixture.componentInstance.ratio()).toBeCloseTo(1 / 3);
    });

    it('une flèche avance de 1 % de la course, pas de 1 Hz', async () => {
      await create({ min: 20, max: 20000, step: 1, value: 1000, logarithmic: true });
      key('ArrowUp');
      expect(changes.at(-1)).toBe(Math.round(1000 * Math.pow(1000, 0.01)));
    });
  });
});
