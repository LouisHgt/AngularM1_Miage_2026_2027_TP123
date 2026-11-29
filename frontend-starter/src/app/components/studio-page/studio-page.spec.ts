import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AudioContextService } from '../../shared/services/audio-context.service';
import { PlaybackEngineService } from '../../shared/services/playback-engine.service';
import { StudioStore } from '../../shared/services/studio.store';
import { TrackPreviewService } from '../../shared/services/track-preview.service';
import { TrackService } from '../../shared/services/track.service';
import { StudioPageComponent } from './studio-page';

const BUFFER = {
  duration: 30,
  length: 0,
  numberOfChannels: 0,
  getChannelData: () => new Float32Array(),
} as unknown as AudioBuffer;

describe('StudioPageComponent', () => {
  let fixture: ComponentFixture<StudioPageComponent>;
  let component: StudioPageComponent;
  const audio = vi.fn();
  const decodeAudioData = vi.fn().mockResolvedValue(BUFFER);

  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom n'implémente pas le dessin sur canvas.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    TestBed.configureTestingModule({
      imports: [StudioPageComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: 'track-1' })) } },
        { provide: TrackService, useValue: { audio } },
        { provide: AudioContextService, useValue: { getOrCreate: () => ({ decodeAudioData }) } },
      ],
    });
  });

  it('charge, décode et ajoute la piste au store', async () => {
    audio.mockReturnValue(of(new Blob(['audio'], { type: 'audio/mpeg' })));
    fixture = TestBed.createComponent(StudioPageComponent);
    component = fixture.componentInstance;

    await fixture.whenStable();

    expect(audio).toHaveBeenCalledWith('track-1');
    expect(decodeAudioData).toHaveBeenCalled();
    expect(component.studio.tracks()).toMatchObject([
      { id: 'track-1', name: 'Piste track-1', kind: 'original', buffer: BUFFER },
    ]);
    expect(component.loading()).toBe(false);
    expect(component.error()).toBe('');
  });

  it('ne conserve pas les pistes d’un morceau précédemment ouvert', async () => {
    audio.mockReturnValue(of(new Blob(['audio'], { type: 'audio/mpeg' })));
    TestBed.inject(StudioStore).addTrack({
      id: 'ancien',
      name: 'Ancien',
      kind: 'original',
      buffer: BUFFER,
    });
    fixture = TestBed.createComponent(StudioPageComponent);
    await fixture.whenStable();

    expect(fixture.componentInstance.studio.tracks().map((track) => track.id)).toEqual(['track-1']);
  });

  it('affiche une erreur si le téléchargement échoue', async () => {
    audio.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 404,
            error: { message: 'Fichier introuvable' },
          }),
      ),
    );
    fixture = TestBed.createComponent(StudioPageComponent);
    component = fixture.componentInstance;

    await fixture.whenStable();

    expect(component.loading()).toBe(false);
    expect(component.error()).toBe('Fichier introuvable');
    expect(component.studio.tracks()).toEqual([]);
  });

  describe('transport (A1)', () => {
    async function openStudio() {
      audio.mockReturnValue(of(new Blob(['audio'], { type: 'audio/mpeg' })));
      fixture = TestBed.createComponent(StudioPageComponent);
      component = fixture.componentInstance;
      await fixture.whenStable();
      fixture.detectChanges();
      const engine = TestBed.inject(PlaybackEngineService);
      const togglePlay = vi.spyOn(engine, 'togglePlay').mockResolvedValue();
      return { engine, togglePlay };
    }

    it('affiche une forme d’onde par piste et le temps total', async () => {
      await openStudio();
      const element = fixture.nativeElement as HTMLElement;
      expect(element.querySelectorAll('app-waveform')).toHaveLength(1);
      expect(element.querySelector('.transport-time')?.textContent).toContain('0:00 / 0:30');
    });

    it('le bouton Lecture lance le moteur et coupe l’écoute seule', async () => {
      const { togglePlay } = await openStudio();
      const stopPreview = vi.spyOn(TestBed.inject(TrackPreviewService), 'stop');
      (fixture.nativeElement.querySelector('.transport-play') as HTMLButtonElement).click();
      expect(stopPreview).toHaveBeenCalled();
      expect(togglePlay).toHaveBeenCalled();
    });

    it('Espace lance ou met en pause la lecture', async () => {
      const { togglePlay } = await openStudio();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      expect(togglePlay).toHaveBeenCalledTimes(1);
    });

    it('Espace sur un bouton garde son comportement normal', async () => {
      const { togglePlay } = await openStudio();
      const button = fixture.nativeElement.querySelector('.transport-play') as HTMLButtonElement;
      button.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      expect(togglePlay).not.toHaveBeenCalled();
    });

    it('un clic sur la forme d’onde déplace la lecture', async () => {
      const { engine } = await openStudio();
      const seek = vi.spyOn(engine, 'seek').mockResolvedValue();
      const slider = fixture.nativeElement.querySelector('[role="slider"]') as HTMLElement;
      vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 300 } as DOMRect);
      slider.dispatchEvent(new MouseEvent('click', { clientX: 150 }));
      expect(seek).toHaveBeenCalledWith(15);
    });
  });
});
