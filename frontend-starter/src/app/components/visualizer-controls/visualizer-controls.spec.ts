import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MusicVisualizerService, VisualizerStatus } from '../../shared/services/music-visualizer.service';
import { VisualizerControlsComponent } from './visualizer-controls';

describe('VisualizerControlsComponent', () => {
  let fixture: ComponentFixture<VisualizerControlsComponent>;
  let service: {
    status: ReturnType<typeof signal<VisualizerStatus>>;
    error: ReturnType<typeof signal<string>>;
    presetName: ReturnType<typeof signal<string>>;
    autoCycle: ReturnType<typeof signal<boolean>>;
    fullscreen: ReturnType<typeof signal<boolean>>;
    next: ReturnType<typeof vi.fn>;
    previous: ReturnType<typeof vi.fn>;
    toggleAutoCycle: ReturnType<typeof vi.fn>;
    toggleFullscreen: ReturnType<typeof vi.fn>;
  };
  const element = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    [...element().querySelectorAll('button')].find(
      (candidate) => candidate.getAttribute('aria-label') === label || candidate.textContent?.trim() === label,
    );

  beforeEach(async () => {
    service = {
      status: signal<VisualizerStatus>('on'),
      error: signal(''),
      presetName: signal('Flexi - alien fish pond'),
      autoCycle: signal(true),
      fullscreen: signal(false),
      next: vi.fn(),
      previous: vi.fn(),
      toggleAutoCycle: vi.fn(),
      toggleFullscreen: vi.fn(),
    };
    TestBed.configureTestingModule({ providers: [{ provide: MusicVisualizerService, useValue: service }] });
    fixture = TestBed.createComponent(VisualizerControlsComponent);
    await fixture.whenStable();
  });

  it('montre le preset et ses commandes', () => {
    expect(element().textContent).toContain('Flexi - alien fish pond');
    button('Visuel suivant')?.click();
    button('Visuel précédent')?.click();
    button('Auto')?.click();
    button('Visuel en plein écran')?.click();
    expect(service.next).toHaveBeenCalled();
    expect(service.previous).toHaveBeenCalled();
    expect(service.toggleAutoCycle).toHaveBeenCalled();
    expect(service.toggleFullscreen).toHaveBeenCalled();
    expect(button('Auto')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('en plein écran, le bouton sert à en sortir', async () => {
    service.fullscreen.set(true);
    await fixture.whenStable();
    expect(button('Quitter le plein écran')).toBeDefined();
  });

  it('affiche le chargement, puis l’erreur éventuelle', async () => {
    service.status.set('loading');
    await fixture.whenStable();
    expect(element().textContent).toContain('Chargement du visuel');

    service.status.set('unsupported');
    service.error.set('Ce navigateur ne sait pas faire de WebGL 2.');
    await fixture.whenStable();
    expect(element().querySelector('[role="alert"]')?.textContent).toContain('WebGL 2');
    expect(button('Visuel suivant')).toBeUndefined();
  });
});
