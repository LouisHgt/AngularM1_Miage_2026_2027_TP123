import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, from, of, switchMap, take } from 'rxjs';
import { AudioContextService } from '../../shared/services/audio-context.service';
import { StemSeparationMode } from '../../shared/models/stem-separation.model';
import { STEM_SEPARATION_MODELS, StemSeparationService } from '../../shared/services/stem-separation.service';
import { PlaybackEngineService } from '../../shared/services/playback-engine.service';
import { StudioStore } from '../../shared/services/studio.store';
import { TrackService } from '../../shared/services/track.service';
import { apiErrorMessage } from '../../shared/utils/api-error';
import { StudioTrack } from '../../shared/models/studio-track.model';
import { ConfirmDialogComponent, ConfirmDialogData } from '../confirm-dialog/confirm-dialog';
import { EffectsPanelComponent } from '../effects-panel/effects-panel';
import { KnobComponent } from '../knob/knob';
import { WaveformComponent } from '../waveform/waveform';
import { SpectrumComponent } from '../spectrum/spectrum';
import { VuMeterComponent } from '../vu-meter/vu-meter';
import { OutputAnalysisService } from '../../shared/services/output-analysis.service';
import { LiveInputService } from '../../shared/services/live-input.service';
import { RecordingService } from '../../shared/services/recording.service';
import { LIVE_INPUT_ID } from '../../shared/models/live-input.model';
import { LiveInputPanelComponent } from '../live-input-panel/live-input-panel';
import { VisualizerComponent } from '../visualizer/visualizer';
import { VisualizerControlsComponent } from '../visualizer-controls/visualizer-controls';
import { TimelineRulerComponent } from '../timeline-ruler/timeline-ruler';
import { MusicVisualizerService } from '../../shared/services/music-visualizer.service';
import { trackPan, trackVolume } from '../../shared/models/mixer-state.model';
import { formatPan, formatRate, formatSemitones, formatVolume } from '../../shared/utils/mixer-format';
import { MIN_LOOP_LENGTH } from '../../shared/utils/loop-region';
import { trackSpan, trackStart } from '../../shared/utils/track-timing';

@Component({
  imports: [RouterLink, WaveformComponent, KnobComponent, EffectsPanelComponent, SpectrumComponent, VuMeterComponent, LiveInputPanelComponent, VisualizerComponent, VisualizerControlsComponent, TimelineRulerComponent],
  host: { '(document:keydown.space)': 'onSpace($event)' },
  templateUrl: './studio-page.html',
  styleUrl: './studio-page.css',
})
export class StudioPageComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly trackService = inject(TrackService);
  private readonly audioContext = inject(AudioContextService);
  readonly stemSeparation = inject(StemSeparationService);
  readonly engine = inject(PlaybackEngineService);
  /** Niveaux et spectre du mix (B3), lus par les vu-mètres et l'analyseur de spectre. */
  readonly output = inject(OutputAnalysisService);
  /** Fond animé WebGL (bonus). */
  readonly visualizer = inject(MusicVisualizerService);
  private readonly liveInput = inject(LiveInputService);
  private readonly recording = inject(RecordingService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = inject(MatDialog);

  readonly studio = inject(StudioStore);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly selectedSeparationMode = signal<StemSeparationMode>('fast');
  readonly separationError = signal('');
  /**
   * Titre du morceau, transmis par la bibliothèque dans l'état de navigation (l'API
   * n'a pas de route pour lire une seule piste). Le navigateur garde cet état au
   * rechargement ; sans lui, on affiche un titre générique.
   */
  private readonly navigatedTitle = navigationTitle(inject(Router));
  readonly songTitle = this.navigatedTitle ?? 'Studio audio';

  constructor() {
    // Le store est un singleton : on repart d'un studio vide pour ne montrer que le morceau ouvert.
    this.engine.stop();
    this.studio.clear();
    this.stemSeparation.reset();
    const subscription = this.route.paramMap
      .pipe(
        take(1),
        switchMap((params) => {
          const id = params.get('id');
          if (!id) {
            return of({ error: 'Identifiant de piste manquant.' });
          }
          this.loading.set(true);
          this.error.set('');
          return this.trackService.audio(id).pipe(
            switchMap((blob) =>
              from(blob.arrayBuffer()).pipe(
                switchMap((data) => from(this.audioContext.getOrCreate().decodeAudioData(data))),
                switchMap((buffer) => of({ id, buffer })),
              ),
            ),
            catchError((requestError: unknown) =>
              of({ error: apiErrorMessage(requestError, 'Impossible de charger la piste dans le studio.') }),
            ),
          );
        }),
      )
      .subscribe({
        next: (result) => {
          if ('error' in result) {
            this.error.set(result.error);
          } else {
            this.studio.addTrack({
              id: result.id,
              name: this.navigatedTitle ?? `Piste ${result.id}`,
              kind: 'original',
              buffer: result.buffer,
            });
            void this.stemSeparation.restoreDraft(result.id);
          }
          this.loading.set(false);
        },
        error: (subscriptionError: unknown) => {
          this.error.set(apiErrorMessage(subscriptionError, 'Impossible de charger le studio.'));
          this.loading.set(false);
        },
      });
    this.destroyRef.onDestroy(() => subscription.unsubscribe());
    this.fitToWindow();
    this.destroyRef.onDestroy(() => this.stemSeparation.dispose());
    this.destroyRef.onDestroy(() => {
      this.engine.stop();
      // Quitter le studio arrête la prise en cours (jetée) et coupe le micro : le voyant
      // d'enregistrement du navigateur s'éteint. Les prises non envoyées sont oubliées.
      this.recording.reset();
      this.liveInput.stop();
      this.studio.clear();
    });
  }

  togglePlay(): void {
    void this.engine.togglePlay();
  }

  stopPlayback(): void {
    this.engine.stop();
  }

  seekTo(seconds: number): void {
    void this.engine.seek(seconds);
  }

  /** Nom court affiché dans la console : « Voix » plutôt que « Titre — Voix ». */
  shortName(track: StudioTrack): string {
    if (track.kind === 'original') {
      return 'Original';
    }
    const separator = track.name.lastIndexOf(' — ');
    return separator >= 0 ? track.name.slice(separator + 3) : track.name;
  }

  /**
   * Couleur de la piste (bord de l'en-tête et forme d'onde), comme dans un vrai
   * studio : une couleur par stem, une pour l'original, une pour les prises.
   */
  trackColor(track: StudioTrack): string {
    if (track.kind === 'original') {
      return 'var(--track-original)';
    }
    if (track.kind === 'recording') {
      return 'var(--track-take)';
    }
    const name = this.shortName(track).toLowerCase();
    const stem = STEM_COLORS.find(([part]) => name.includes(part));
    return stem ? stem[1] : 'var(--track-other)';
  }

  kindLabel(track: StudioTrack): string {
    return { original: 'morceau complet', stem: 'stem', recording: 'prise' }[track.kind];
  }

  /** Vrai s'il y a au moins un message de séparation, de brouillon ou de lecture à afficher. */
  hasSeparationMessage(): boolean {
    const separation = this.stemSeparation;
    return (
      separation.status() === 'running' ||
      separation.status() === 'done' ||
      !!this.separationError() ||
      !!separation.draft() ||
      !!separation.draftNotice() ||
      !!separation.draftError() ||
      this.engine.preparing() ||
      !!this.engine.error() ||
      !!this.loopNotice()
    );
  }

  /**
   * Sur un écran assez grand, le studio occupe exactement la hauteur restante de la
   * fenêtre : seules la liste des pistes et le rack d'effets défilent à l'intérieur.
   */
  private fitToWindow(): void {
    const host = inject(ElementRef<HTMLElement>).nativeElement;
    const fit = () => {
      const top = host.getBoundingClientRect().top + window.scrollY;
      // Marge basse du conteneur (<main>) : sans elle, la page déborderait de quelques pixels.
      const parent = host.parentElement ? getComputedStyle(host.parentElement) : null;
      const bottom = parent ? parseFloat(parent.marginBottom) + parseFloat(parent.paddingBottom) : 0;
      host.style.setProperty('--studio-height', `${Math.max(520, window.innerHeight - top - bottom - 8)}px`);
    };
    afterNextRender(() => {
      fit();
      window.addEventListener('resize', fit);
      this.destroyRef.onDestroy(() => window.removeEventListener('resize', fit));
    });
  }

  /** Explique pourquoi la boucle n'a pas changé (A et B trop proches). */
  readonly loopNotice = signal('');

  /** Place A ou B de la boucle sur la position de lecture. */
  setLoopPoint(point: 'start' | 'end'): void {
    const applied = this.studio.setLoopPoint(point, this.engine.position(), this.engine.duration());
    this.loopNotice.set(
      applied
        ? ''
        : `Boucle trop courte : déplace la lecture d’au moins ${MIN_LOOP_LENGTH.toLocaleString('fr-FR')} s avant de placer ${point === 'start' ? 'A' : 'B'}.`,
    );
  }

  /** Boucle dessinée en glissant sur une forme d'onde. */
  selectLoop(a: number, b: number): void {
    const applied = this.studio.setLoop(a, b, this.engine.duration());
    this.loopNotice.set(applied ? '' : 'Boucle trop courte : glisse un peu plus loin sur la forme d’onde.');
  }

  clearLoop(): void {
    this.studio.clearLoop();
    this.loopNotice.set('');
  }

  /** Piste dont la chaîne d'effets est ouverte. */
  readonly selectedTrack = computed(() => {
    const id = this.studio.mixer().selectedTrackId;
    return this.studio.tracks().find((track) => track.id === id) ?? null;
  });

  toggleEffects(trackId: string): void {
    this.studio.selectTrack(this.studio.mixer().selectedTrackId === trackId ? null : trackId);
  }

  /** Chaîne d'effets de l'entrée live (B4), rangée dans le store comme celle d'une piste. */
  readonly liveInputId = LIVE_INPUT_ID;
  readonly inputFxOpen = computed(() => this.studio.mixer().selectedTrackId === LIVE_INPUT_ID);

  toggleInputEffects(): void {
    this.toggleEffects(LIVE_INPUT_ID);
  }

  isMuted(trackId: string): boolean {
    return this.studio.mixer().mutedTrackIds.includes(trackId);
  }

  isSolo(trackId: string): boolean {
    return this.studio.mixer().soloTrackIds.includes(trackId);
  }

  volume(trackId: string): number {
    return trackVolume(this.studio.mixer(), trackId);
  }

  pan(trackId: string): number {
    return trackPan(this.studio.mixer(), trackId);
  }

  muteTitle(track: StudioTrack): string {
    if (this.isMuted(track.id) && track.kind === 'original' && this.hasStems()) {
      return 'Original coupé : les stems redonnent déjà le morceau. Clique pour le réentendre.';
    }
    return this.isMuted(track.id) ? 'Réactiver la piste' : 'Couper la piste';
  }

  hasStems(): boolean {
    return this.studio.tracks().some((track) => track.kind === 'stem');
  }

  /** Position et étendue de chaque piste sur le morceau (une prise peut commencer plus tard). */
  readonly trackStart = trackStart;
  readonly trackSpan = trackSpan;

  readonly formatVolume = formatVolume;
  readonly formatPan = formatPan;
  readonly formatRate = formatRate;
  readonly formatSemitones = formatSemitones;

  /** Espace lance ou met en pause, sauf dans un champ ou sur un bouton (qui gèrent déjà Espace). */
  onSpace(event: Event): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, button, a, [contenteditable="true"]')) {
      return;
    }
    if (this.loading() || this.error() || this.studio.tracks().length === 0) {
      return;
    }
    event.preventDefault();
    this.togglePlay();
  }

  draftLabel(): string {
    const draft = this.stemSeparation.draft();
    if (!draft) {
      return '';
    }
    const mode = STEM_SEPARATION_MODELS[draft.mode].label.toLowerCase();
    return `Brouillon enregistré dans ce navigateur (mode ${mode}, ${new Date(draft.savedAt).toLocaleString('fr-FR')}).`;
  }

  /**
   * Le brouillon peut représenter plusieurs minutes de calcul (mode Qualité) :
   * on demande confirmation, comme pour la suppression d'une piste.
   */
  deleteDraft(): void {
    const original = this.studio.tracks().find((track) => track.kind === 'original');
    if (!original) {
      return;
    }
    const data: ConfirmDialogData = {
      title: 'Supprimer le brouillon',
      message:
        'Les quatre stems seront retirés du studio et effacés de ce navigateur. Il faudra relancer la séparation pour les retrouver.',
      confirmLabel: 'Supprimer',
      danger: true,
    };
    this.dialog
      .open<ConfirmDialogComponent, ConfirmDialogData, boolean>(ConfirmDialogComponent, { data })
      .afterClosed()
      .subscribe({
        next: (confirmed) => {
          if (confirmed) {
            void this.stemSeparation.deleteDraft(original.id);
          }
        },
        error: () => console.error('[StudioPage] Dialogue de confirmation interrompu'),
      });
  }

  formatTime(seconds: number): string {
    const total = Math.floor(seconds);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }

  /** Bords de la boucle au dixième de seconde : une boucle se règle finement. */
  formatLoopTime(seconds: number): string {
    const tenths = Math.floor(seconds * 10) % 10;
    return `${this.formatTime(seconds)}.${tenths}`;
  }

  separateOriginal(): void {
    const original = this.studio.tracks().find((track) => track.kind === 'original');
    if (!original) {
      this.separationError.set('Aucune piste originale n’est disponible.');
      return;
    }

    this.separationError.set('');
    this.stemSeparation
      .separate(original.id, this.selectedSeparationMode())
      .catch((separationError: unknown) => {
        this.separationError.set(
          separationError instanceof Error ? separationError.message : 'La séparation a échoué.',
        );
      });
  }
}

/** Couleur de chaque stem, reconnu à son nom (voir `StemSeparationService`). */
const STEM_COLORS: ReadonlyArray<[string, string]> = [
  ['voix', 'var(--track-voice)'],
  ['batterie', 'var(--track-drums)'],
  ['basse', 'var(--track-bass)'],
  ['autre', 'var(--track-other)'],
];

function navigationTitle(router: Router): string | null {
  const fromNavigation = router.currentNavigation()?.extras.state?.['title'];
  const fromHistory = typeof history !== 'undefined' ? (history.state as { title?: unknown } | null)?.title : undefined;
  const title = fromNavigation ?? fromHistory;
  return typeof title === 'string' && title.trim() ? title.trim() : null;
}
