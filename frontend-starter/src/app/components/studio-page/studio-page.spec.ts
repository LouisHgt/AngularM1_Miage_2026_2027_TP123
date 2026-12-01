import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AudioContextService } from '../../shared/services/audio-context.service';
import { PlaybackEngineService } from '../../shared/services/playback-engine.service';
import { StemSeparationService } from '../../shared/services/stem-separation.service';
import { StudioStore } from '../../shared/services/studio.store';
import { TrackService } from '../../shared/services/track.service';
import { LiveInputService } from '../../shared/services/live-input.service';
import { RecordingService } from '../../shared/services/recording.service';
import { MusicVisualizerService } from '../../shared/services/music-visualizer.service';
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

    it('le bouton Lecture lance le moteur', async () => {
      const { togglePlay } = await openStudio();
      (fixture.nativeElement.querySelector('.transport-play') as HTMLButtonElement).click();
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
      const slider = fixture.nativeElement.querySelector('app-waveform [role="slider"]') as HTMLElement;
      vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 300 } as DOMRect);
      slider.dispatchEvent(new MouseEvent('click', { clientX: 150 }));
      expect(seek).toHaveBeenCalledWith(15);
    });
  });

  describe('console (A2)', () => {
    async function openStudio() {
      audio.mockReturnValue(of(new Blob(['audio'], { type: 'audio/mpeg' })));
      fixture = TestBed.createComponent(StudioPageComponent);
      component = fixture.componentInstance;
      await fixture.whenStable();
      fixture.detectChanges();
    }
    const element = () => fixture.nativeElement as HTMLElement;

    it('affiche M, S, volume et balance pour chaque piste, et le volume général', async () => {
      await openStudio();
      expect(element().querySelector('[aria-label="Couper Piste track-1"]')).not.toBeNull();
      expect(element().querySelector('[aria-label="Solo Piste track-1"]')).not.toBeNull();
      expect(element().querySelector('[aria-label="Volume de Piste track-1"]')).not.toBeNull();
      expect(element().querySelector('[aria-label="Balance de Piste track-1"]')).not.toBeNull();
      expect(element().querySelector('[aria-label="Volume général"]')).not.toBeNull();
    });

    it('M coupe la piste et l’indique avec aria-pressed', async () => {
      await openStudio();
      const mute = element().querySelector('.toggle.mute') as HTMLButtonElement;
      mute.click();
      fixture.detectChanges();
      expect(component.studio.mixer().mutedTrackIds).toEqual(['track-1']);
      expect(mute.getAttribute('aria-pressed')).toBe('true');
      expect(element().querySelector('.track-row')?.classList).toContain('silent');
    });

    it('S met la piste en solo', async () => {
      await openStudio();
      (element().querySelector('.toggle.solo') as HTMLButtonElement).click();
      expect(component.studio.mixer().soloTrackIds).toEqual(['track-1']);
    });

    it('le bouton de volume modifie le volume de la piste dans le store', async () => {
      await openStudio();
      const knob = element().querySelector('[aria-label="Volume de Piste track-1"]') as HTMLElement;
      knob.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
      expect(component.studio.mixer().trackVolumes['track-1']).toBe(0.99);
    });
  });

  describe('effets (A3)', () => {
    it('le bouton FX ouvre puis ferme le panneau d’effets de la piste', async () => {
      audio.mockReturnValue(of(new Blob(['audio'], { type: 'audio/mpeg' })));
      fixture = TestBed.createComponent(StudioPageComponent);
      component = fixture.componentInstance;
      await fixture.whenStable();
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;
      const fx = element.querySelector('[aria-label="Effets de Piste track-1"]') as HTMLButtonElement;

      fx.click();
      fixture.detectChanges();
      expect(fx.getAttribute('aria-pressed')).toBe('true');
      expect(element.querySelector('app-effects-panel')?.textContent).toContain('EQ graphique');

      fx.click();
      fixture.detectChanges();
      expect(element.querySelector('app-effects-panel')).toBeNull();
    });
  });

  describe('boucle A–B (A4)', () => {
    async function openStudio() {
      audio.mockReturnValue(of(new Blob(['audio'], { type: 'audio/mpeg' })));
      fixture = TestBed.createComponent(StudioPageComponent);
      component = fixture.componentInstance;
      await fixture.whenStable();
      fixture.detectChanges();
    }
    const element = () => fixture.nativeElement as HTMLElement;
    const button = (label: string) => element().querySelector(`[aria-label^="${label}"]`) as HTMLButtonElement;

    it('A et B placent les bords sur la position de lecture et activent la boucle', async () => {
      await openStudio();
      component.studio.updateMixer({ position: 5 });
      button('Placer le début').click();
      component.studio.updateMixer({ position: 12.34 });
      button('Placer la fin').click();
      fixture.detectChanges();
      expect(component.studio.mixer()).toMatchObject({ loop: { start: 5, end: 12.34 }, loopEnabled: true });
      expect(element().querySelector('.loop-range')?.textContent).toBe('0:05.0 → 0:12.3');
      expect(element().querySelector('.loop-toggle')?.getAttribute('aria-pressed')).toBe('true');
    });

    it('le bouton Boucle est désactivé tant qu’aucune région n’existe', async () => {
      await openStudio();
      expect((element().querySelector('.loop-toggle') as HTMLButtonElement).disabled).toBe(true);
    });

    it('✕ efface la boucle', async () => {
      await openStudio();
      component.studio.setLoop(2, 8, 30);
      fixture.detectChanges();
      button('Effacer la boucle').click();
      expect(component.studio.mixer().loop).toBeNull();
    });
  });

  describe('vitesse et tonalité (A5)', () => {
    it('les boutons Vitesse et Tonalité règlent le store', async () => {
      audio.mockReturnValue(of(new Blob(['audio'], { type: 'audio/mpeg' })));
      fixture = TestBed.createComponent(StudioPageComponent);
      component = fixture.componentInstance;
      await fixture.whenStable();
      fixture.detectChanges();
      const element = fixture.nativeElement as HTMLElement;
      const rate = element.querySelector('[aria-label="Vitesse de lecture"]') as HTMLElement;
      const pitch = element.querySelector('[aria-label="Transposition"]') as HTMLElement;
      rate.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
      pitch.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
      expect(component.studio.mixer()).toMatchObject({ playbackRate: 0.95, semitones: 1 });
      fixture.detectChanges();
      expect(rate.getAttribute('aria-valuetext')).toBe('95 %');
      expect(pitch.getAttribute('aria-valuetext')).toBe('+1 demi-ton');
    });
  });

  describe('mise en page sur une page', () => {
    afterEach(() => history.replaceState(null, ''));

    async function openStudio() {
      audio.mockReturnValue(of(new Blob(['audio'], { type: 'audio/mpeg' })));
      fixture = TestBed.createComponent(StudioPageComponent);
      component = fixture.componentInstance;
      await fixture.whenStable();
      fixture.detectChanges();
    }

    it('affiche le titre transmis par la bibliothèque et nomme la piste avec', async () => {
      history.replaceState({ title: 'Blues en mi' }, '');
      await openStudio();
      const element = fixture.nativeElement as HTMLElement;
      expect(element.querySelector('h1')?.textContent).toBe('Blues en mi');
      expect(component.studio.tracks()[0].name).toBe('Blues en mi');
    });

    it('sans titre transmis, garde un titre générique', async () => {
      await openStudio();
      expect((fixture.nativeElement as HTMLElement).querySelector('h1')?.textContent).toBe('Studio audio');
      expect(component.studio.tracks()[0].name).toBe('Piste track-1');
    });

    it('affiche des noms courts dans la console', async () => {
      await openStudio();
      component.studio.addTrack({ id: 'v', name: 'Blues en mi — Voix', kind: 'stem', buffer: BUFFER });
      fixture.detectChanges();
      const names = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.channel-title strong')].map(
        (name) => name.textContent,
      );
      expect(names).toEqual(['Original', 'Voix']);
    });

    it('sans piste choisie, une ligne explique comment ouvrir les effets', async () => {
      await openStudio();
      expect((fixture.nativeElement as HTMLElement).querySelector('.fx-hint')?.textContent).toContain('FX');
    });
  });

  describe('corrections de l’audit', () => {
    async function openStudio() {
      audio.mockReturnValue(of(new Blob(['audio'], { type: 'audio/mpeg' })));
      fixture = TestBed.createComponent(StudioPageComponent);
      component = fixture.componentInstance;
      await fixture.whenStable();
      fixture.detectChanges();
    }
    const element = () => fixture.nativeElement as HTMLElement;

    it('A et B au même endroit : un message explique pourquoi la boucle ne change pas', async () => {
      await openStudio();
      component.studio.updateMixer({ position: 10 });
      component.setLoopPoint('start');
      component.setLoopPoint('end');
      fixture.detectChanges();
      expect(element().querySelector('.loop-notice')?.textContent).toContain('Boucle trop courte');
      component.studio.updateMixer({ position: 15 });
      component.setLoopPoint('end');
      fixture.detectChanges();
      expect(element().querySelector('.loop-notice')).toBeNull();
      expect(component.studio.mixer().loop).toEqual({ start: 10, end: 15 });
    });

    it('un glissement trop court affiche aussi le message', async () => {
      await openStudio();
      component.selectLoop(5, 5.02);
      expect(component.loopNotice()).toContain('Boucle trop courte');
      component.selectLoop(5, 9);
      expect(component.loopNotice()).toBe('');
    });

    it('Supprimer le brouillon demande confirmation et ne supprime rien si on annule', async () => {
      await openStudio();
      const deleteDraft = vi.spyOn(TestBed.inject(StemSeparationService), 'deleteDraft').mockResolvedValue();
      const open = vi
        .spyOn(TestBed.inject(MatDialog), 'open')
        .mockReturnValueOnce({ afterClosed: () => of(false) } as never)
        .mockReturnValueOnce({ afterClosed: () => of(true) } as never);

      component.deleteDraft();
      expect(open).toHaveBeenCalledTimes(1);
      expect(deleteDraft).not.toHaveBeenCalled();

      component.deleteDraft();
      expect(deleteDraft).toHaveBeenCalledWith('track-1');
    });
  });

  describe('entrée live (B4)', () => {
    async function openStudio() {
      audio.mockReturnValue(of(new Blob(['audio'], { type: 'audio/mpeg' })));
      fixture = TestBed.createComponent(StudioPageComponent);
      component = fixture.componentInstance;
      await fixture.whenStable();
      fixture.detectChanges();
    }
    const element = () => fixture.nativeElement as HTMLElement;

    it('affiche la zone « Entrée live » en bas du studio', async () => {
      await openStudio();
      expect(element().querySelector('.bottom app-live-input-panel h2')?.textContent).toContain('Entrée live');
    });

    it('ouvre la chaîne d’entrée dans le rack, et une piste la remplace', async () => {
      await openStudio();
      component.toggleInputEffects();
      fixture.detectChanges();
      expect(component.inputFxOpen()).toBe(true);
      const panel = element().querySelector('app-effects-panel section');
      expect(panel?.getAttribute('aria-label')).toBe('Effets de Entrée live');
      expect(panel?.textContent).toContain('Distorsion');
      expect(panel?.textContent).toContain('Delay');

      component.toggleEffects('track-1');
      fixture.detectChanges();
      expect(component.inputFxOpen()).toBe(false);
      expect(element().querySelector('app-effects-panel section')?.getAttribute('aria-label')).toBe(
        'Effets de Original',
      );
    });

    it('quitter le studio coupe l’entrée live et oublie les prises (B5)', async () => {
      await openStudio();
      const stop = vi.spyOn(TestBed.inject(LiveInputService), 'stop');
      const reset = vi.spyOn(TestBed.inject(RecordingService), 'reset');
      fixture.destroy();
      expect(stop).toHaveBeenCalled();
      expect(reset).toHaveBeenCalled();
    });

    it('transmet le titre du morceau à la zone d’entrée, pour nommer les prises', async () => {
      await openStudio();
      const panel = fixture.debugElement.query((node) => node.name === 'app-live-input-panel');
      expect(panel.componentInstance.songTitle()).toBe(component.songTitle);
    });

    it('donne une couleur à chaque piste selon son rôle, comme un vrai studio', async () => {
      await openStudio();
      const track = (kind: 'original' | 'stem' | 'recording', name: string) => ({ id: name, name, kind, buffer: BUFFER });
      expect(component.trackColor(track('original', 'Morceau'))).toBe('var(--track-original)');
      expect(component.trackColor(track('stem', 'Morceau — Voix'))).toBe('var(--track-voice)');
      expect(component.trackColor(track('stem', 'Morceau — Batterie'))).toBe('var(--track-drums)');
      expect(component.trackColor(track('stem', 'Morceau — Basse'))).toBe('var(--track-bass)');
      expect(component.trackColor(track('stem', 'Morceau — Autres'))).toBe('var(--track-other)');
      expect(component.trackColor(track('recording', 'Prise 1'))).toBe('var(--track-take)');
    });

    it('dessine une prise à sa position sur le morceau, sur la durée qu’elle y occupe', async () => {
      await openStudio();
      component.studio.addTrack({
        id: 'prise',
        name: 'Prise 1',
        kind: 'recording',
        buffer: { ...BUFFER, duration: 10 } as AudioBuffer,
        startAt: 12,
        recordedRate: 0.5,
      });
      fixture.detectChanges();
      const waveforms = fixture.debugElement.queryAll((node) => node.name === 'app-waveform');
      const take = waveforms.at(-1)!.componentInstance;
      expect(take.start()).toBe(12);
      expect(take.span()).toBe(5); // 10 s enregistrées à 50 % couvrent 5 s du morceau
      expect(waveforms[0].componentInstance.start()).toBe(0);
    });

    it('affiche une règle de temps au-dessus des pistes et une barre d’état', async () => {
      await openStudio();
      expect(element().querySelector('app-timeline-ruler')).not.toBeNull();
      expect(element().querySelector('.statusbar .messages')).not.toBeNull();
      expect(element().querySelector('.statusbar .shortcuts')?.textContent).toContain('Espace');
      const row = element().querySelector('.track-row') as HTMLElement;
      expect(row.style.getPropertyValue('--track-color')).toBe('var(--track-original)');
    });

    it('le bouton Visuel montre ou cache le fond animé (bonus)', async () => {
      localStorage.removeItem('webjam.visualizer');
      await openStudio();
      const toggle = [...element().querySelectorAll('button')].find((button) => button.textContent?.includes('Visuel'));
      expect(toggle?.getAttribute('aria-pressed')).toBe('false');
      expect(element().querySelector('app-visualizer')).toBeNull();

      toggle?.click();
      fixture.detectChanges();
      expect(TestBed.inject(MusicVisualizerService).enabled()).toBe(true);
      expect(toggle?.getAttribute('aria-pressed')).toBe('true');
      expect(element().querySelector('app-visualizer')).not.toBeNull();
      // Le visuel est le fond du studio ; ses commandes sont dans la barre d'état.
      expect(element().querySelector('.studio')?.classList).toContain('with-visual');
      expect(element().querySelector('.studio > app-visualizer.backdrop')).not.toBeNull();
      expect(element().querySelector('.statusbar app-visualizer-controls')).not.toBeNull();

      toggle?.click();
      fixture.detectChanges();
      expect(element().querySelector('app-visualizer')).toBeNull();
    });
  });
});
