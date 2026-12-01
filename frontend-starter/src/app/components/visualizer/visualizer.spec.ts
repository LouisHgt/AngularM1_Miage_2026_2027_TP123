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
    fullscreen: ReturnType<typeof signal<boolean>>;
    playing: ReturnType<typeof signal<boolean>>;
    attach: ReturnType<typeof vi.fn>;
    detach: ReturnType<typeof vi.fn>;
    syncFullscreen: ReturnType<typeof vi.fn>;
  };
  const element = () => fixture.nativeElement as HTMLElement;

  beforeEach(async () => {
    service = {
      status: signal<VisualizerStatus>('on'),
      error: signal(''),
      presetName: signal('Flexi - alien fish pond'),
      autoCycle: signal(true),
      fullscreen: signal(false),
      playing: signal(false),
      attach: vi.fn(async () => undefined),
      detach: vi.fn(),
      syncFullscreen: vi.fn(),
    };
    TestBed.configureTestingModule({ providers: [{ provide: MusicVisualizerService, useValue: service }] });
    fixture = TestBed.createComponent(VisualizerComponent);
    await fixture.whenStable();
  });

  it('prête son canvas au service, puis le reprend à la destruction', () => {
    expect(service.attach).toHaveBeenCalledWith(element().querySelector('canvas'));
    fixture.destroy();
    expect(service.detach).toHaveBeenCalled();
  });

  it('en fond du studio, ne montre aucune commande par-dessus le visuel', () => {
    expect(element().querySelector('app-visualizer-controls')).toBeNull();
  });

  it('en plein écran, affiche ses commandes par-dessus le visuel', async () => {
    service.fullscreen.set(true);
    await fixture.whenStable();
    expect(element().querySelector('app-visualizer-controls.hud')?.textContent).toContain('Flexi - alien fish pond');
  });

  it('sans son, passe au repos (atténué), et revient avec la lecture', async () => {
    expect(element().classList).toContain('resting');
    service.playing.set(true);
    await fixture.whenStable();
    expect(element().classList).not.toContain('resting');
  });

  it('suit l’entrée et la sortie du plein écran', () => {
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(service.syncFullscreen).toHaveBeenCalled();
  });
});
