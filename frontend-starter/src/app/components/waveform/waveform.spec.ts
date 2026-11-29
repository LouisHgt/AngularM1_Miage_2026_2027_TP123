import { ComponentFixture, TestBed } from '@angular/core/testing';
import { KEYBOARD_STEP, WaveformComponent } from './waveform';

const BUFFER = {
  duration: 60,
  length: 4,
  numberOfChannels: 1,
  getChannelData: () => Float32Array.from([0.1, -0.1, 0.5, -0.5]),
} as unknown as AudioBuffer;

describe('WaveformComponent', () => {
  let fixture: ComponentFixture<WaveformComponent>;
  let seeks: number[];

  beforeEach(async () => {
    // jsdom n'implémente pas le dessin sur canvas.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    fixture = TestBed.createComponent(WaveformComponent);
    fixture.componentRef.setInput('buffer', BUFFER);
    fixture.componentRef.setInput('label', 'Voix');
    fixture.componentRef.setInput('duration', 120);
    fixture.componentRef.setInput('position', 30);
    seeks = [];
    fixture.componentInstance.seek.subscribe((seconds) => seeks.push(seconds));
    await fixture.whenStable();
  });

  const slider = () => fixture.nativeElement.querySelector('[role="slider"]') as HTMLElement;

  it('place la tête de lecture selon la position', () => {
    const playhead = fixture.nativeElement.querySelector('.playhead') as HTMLElement;
    expect(playhead.style.left).toBe('25%');
  });

  it('expose la position aux lecteurs d’écran', () => {
    expect(slider().getAttribute('aria-label')).toBe('Position de lecture, piste Voix');
    expect(slider().getAttribute('aria-valuenow')).toBe('30');
    expect(slider().getAttribute('aria-valuemax')).toBe('120');
    expect(slider().getAttribute('aria-valuetext')).toBe('0 min 30 s sur 2 min 0 s');
  });

  it('un clic demande un déplacement proportionnel à la largeur', () => {
    vi.spyOn(slider(), 'getBoundingClientRect').mockReturnValue({ left: 100, width: 400 } as DOMRect);
    slider().dispatchEvent(new MouseEvent('click', { clientX: 300 }));
    expect(seeks).toEqual([60]);
  });

  it('les flèches avancent ou reculent de quelques secondes', () => {
    slider().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    slider().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    expect(seeks).toEqual([30 + KEYBOARD_STEP, 30 - KEYBOARD_STEP]);
  });

  it('Début et Fin vont aux extrémités', () => {
    slider().dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }));
    slider().dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
    expect(seeks).toEqual([0, 120]);
  });

  it('une piste plus courte que le morceau n’occupe qu’une partie de la largeur', () => {
    expect(fixture.componentInstance.widthRatio()).toBe(0.5);
  });
});
