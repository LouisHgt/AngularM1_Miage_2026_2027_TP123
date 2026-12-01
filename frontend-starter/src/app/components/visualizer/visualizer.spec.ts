import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MusicVisualizerService, VisualizerStatus } from '../../shared/services/music-visualizer.service';
import { VisualizerComponent } from './visualizer';

describe('VisualizerComponent', () => {
  let fixture: ComponentFixture<VisualizerComponent>;
  let service: {
    status: ReturnType<typeof signal<VisualizerStatus>>;
    error: ReturnType<typeof signal<string>>;
    presetName: ReturnType<typeof signal<string>>;
    autoCycle: ReturnType<typeof signal<boolean>>;
    attach: ReturnType<typeof vi.fn>;
    detach: ReturnType<typeof vi.fn>;
    next: ReturnType<typeof vi.fn>;
    previous: ReturnType<typeof vi.fn>;
    toggleAutoCycle: ReturnType<typeof vi.fn>;
  };
  const button = (label: string) =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find(
      (element) => element.getAttribute('aria-label') === label || element.textContent?.trim() === label,
    );

  beforeEach(async () => {
    service = {
      status: signal<VisualizerStatus>('on'),
      error: signal(''),
      presetName: signal('Flexi - alien fish pond'),
      autoCycle: signal(true),
      attach: vi.fn(async () => undefined),
      detach: vi.fn(),
      next: vi.fn(),
      previous: vi.fn(),
      toggleAutoCycle: vi.fn(),
    };
    TestBed.configureTestingModule({ providers: [{ provide: MusicVisualizerService, useValue: service }] });
    fixture = TestBed.createComponent(VisualizerComponent);
    await fixture.whenStable();
  });

  it('prête son canvas au service, puis le reprend à la destruction', () => {
    const canvas = (fixture.nativeElement as HTMLElement).querySelector('canvas');
    expect(service.attach).toHaveBeenCalledWith(canvas);
    fixture.destroy();
    expect(service.detach).toHaveBeenCalled();
  });

  it('montre le preset et les commandes', () => {
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Flexi - alien fish pond');
    button('Visuel suivant')?.click();
    button('Visuel précédent')?.click();
    button('Auto')?.click();
    expect(service.next).toHaveBeenCalled();
    expect(service.previous).toHaveBeenCalled();
    expect(service.toggleAutoCycle).toHaveBeenCalled();
    expect(button('Auto')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('affiche le chargement, puis l’erreur éventuelle', async () => {
    service.status.set('loading');
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Chargement du visuel');

    service.status.set('unsupported');
    service.error.set('Ce navigateur ne sait pas faire de WebGL 2.');
    await fixture.whenStable();
    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('WebGL 2');
    expect(button('Visuel suivant')).toBeUndefined();
  });
});
