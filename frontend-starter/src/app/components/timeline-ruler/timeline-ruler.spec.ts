import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TimelineRulerComponent } from './timeline-ruler';

describe('TimelineRulerComponent', () => {
  let fixture: ComponentFixture<TimelineRulerComponent>;
  let component: TimelineRulerComponent;
  const ruler = () => (fixture.nativeElement as HTMLElement).querySelector('.ruler') as HTMLElement;

  beforeEach(async () => {
    fixture = TestBed.createComponent(TimelineRulerComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('duration', 60);
    fixture.componentRef.setInput('position', 15);
    component.setWidth(640);
    await fixture.whenStable();
  });

  it('affiche les repères chiffrés de la durée', () => {
    const labels = [...ruler().querySelectorAll('.label')].map((label) => label.textContent?.trim());
    expect(labels).toEqual(['0:00', '0:10', '0:20', '0:30', '0:40', '0:50', '1:00']);
  });

  it('place la tête de lecture à la position', () => {
    expect((ruler().querySelector('.playhead') as HTMLElement).style.left).toBe('25%');
  });

  it('montre la boucle, active ou non', async () => {
    fixture.componentRef.setInput('loop', { start: 30, end: 45 });
    await fixture.whenStable();
    const loop = ruler().querySelector('.loop') as HTMLElement;
    expect(loop.style.left).toBe('50%');
    expect(loop.style.width).toBe('25%');
    expect(loop.classList).not.toContain('active');

    fixture.componentRef.setInput('loopEnabled', true);
    await fixture.whenStable();
    expect(loop.classList).toContain('active');
  });

  it('un clic demande d’aller au temps cliqué', () => {
    const seek = vi.fn();
    component.seek.subscribe(seek);
    vi.spyOn(ruler(), 'getBoundingClientRect').mockReturnValue({ left: 100, width: 400 } as DOMRect);
    ruler().dispatchEvent(new MouseEvent('click', { clientX: 300, bubbles: true }));
    expect(seek).toHaveBeenCalledWith(30);
  });

  it('est cachée aux lecteurs d’écran (les formes d’onde se pilotent déjà au clavier)', () => {
    expect(ruler().getAttribute('aria-hidden')).toBe('true');
  });
});
