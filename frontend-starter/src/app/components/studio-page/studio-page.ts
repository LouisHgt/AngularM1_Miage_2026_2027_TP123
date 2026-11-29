import { Component, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, from, of, switchMap, take } from 'rxjs';
import { AudioContextService } from '../../shared/services/audio-context.service';
import { StemSeparationMode } from '../../shared/models/stem-separation.model';
import { STEM_SEPARATION_MODELS, StemSeparationService } from '../../shared/services/stem-separation.service';
import { PlaybackEngineService } from '../../shared/services/playback-engine.service';
import { StudioStore } from '../../shared/services/studio.store';
import { TrackPreviewService } from '../../shared/services/track-preview.service';
import { TrackService } from '../../shared/services/track.service';
import { apiErrorMessage } from '../../shared/utils/api-error';
import { StudioTrack } from '../../shared/models/studio-track.model';
import { WaveformComponent } from '../waveform/waveform';

@Component({
  imports: [RouterLink, WaveformComponent],
  host: { '(document:keydown.space)': 'onSpace($event)' },
  templateUrl: './studio-page.html',
  styleUrl: './studio-page.css',
})
export class StudioPageComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly trackService = inject(TrackService);
  private readonly audioContext = inject(AudioContextService);
  readonly stemSeparation = inject(StemSeparationService);
  readonly preview = inject(TrackPreviewService);
  readonly engine = inject(PlaybackEngineService);
  private readonly destroyRef = inject(DestroyRef);

  readonly studio = inject(StudioStore);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly selectedSeparationMode = signal<StemSeparationMode>('fast');
  readonly separationError = signal('');

  constructor() {
    // Le store est un singleton : on repart d'un studio vide pour ne montrer que le morceau ouvert.
    this.preview.stop();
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
              name: `Piste ${result.id}`,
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
    this.destroyRef.onDestroy(() => this.stemSeparation.dispose());
    this.destroyRef.onDestroy(() => {
      this.preview.stop();
      this.engine.stop();
      this.studio.clear();
    });
  }

  /** Lecture ou pause de toutes les pistes ; coupe l'écoute individuelle d'une piste. */
  togglePlay(): void {
    this.preview.stop();
    void this.engine.togglePlay();
  }

  stopPlayback(): void {
    this.engine.stop();
  }

  seekTo(seconds: number): void {
    void this.engine.seek(seconds);
  }

  /** Écoute d'une seule piste (B1) : met d'abord le morceau complet en pause. */
  previewTrack(track: StudioTrack): void {
    this.engine.pause();
    void this.preview.toggle(track);
  }

  mutedReason(track: StudioTrack): string {
    return track.kind === 'original'
      ? 'Les stems redonnent déjà le morceau : l’original est coupé pour ne pas doubler le son.'
      : 'Piste coupée.';
  }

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

  deleteDraft(): void {
    const original = this.studio.tracks().find((track) => track.kind === 'original');
    if (original) {
      this.preview.stop();
      void this.stemSeparation.deleteDraft(original.id);
    }
  }

  formatTime(seconds: number): string {
    const total = Math.floor(seconds);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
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
