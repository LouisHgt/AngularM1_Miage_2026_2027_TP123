import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { HttpEventType } from '@angular/common/http';
import { RecordingSource, RecordingStatus, Take } from '../models/recording.model';
import { apiErrorMessage } from '../utils/api-error';
import {
  asciiFileName,
  baseMimeType,
  extensionFor,
  nudgeToSongSeconds,
  pickRecordingMimeType,
  recordingLatency,
  stripAudioExtension,
  takeStartAt,
} from '../utils/take-audio';
import { LiveInputService } from './live-input.service';
import { PlaybackEngineService } from './playback-engine.service';
import { StudioStore } from './studio.store';
import { TrackService } from './track.service';

/** Limite d'envoi du backend (25 Mo). */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
/** Débit de l'Opus enregistré : bonne qualité pour un instrument, ≈ 1,2 Mo par minute. */
export const RECORDING_BITS_PER_SECOND = 160_000;
/** Intervalle de remise des morceaux de fichier par `MediaRecorder`, en ms. */
export const RECORDER_TIMESLICE_MS = 250;
/** Décalage manuel maximal d'une prise, en millisecondes. */
export const MAX_NUDGE_MS = 1000;

const CALIBRATION_KEY = 'webjam.takeCalibrationMs';

/** Enregistrement en cours : de quoi le terminer et caler la prise. */
interface ActiveRecording {
  recorder: MediaRecorder;
  destination: MediaStreamAudioDestinationNode;
  tapped: AudioNode;
  chunks: Blob[];
  source: RecordingSource;
  /** Position du morceau au départ de l'enregistrement. */
  startPosition: number;
  /** Vitesse du morceau pendant la prise. */
  rate: number;
  /** Latence compensée, en secondes. */
  latency: number;
  context: AudioContext;
  /** Vrai si l'utilisateur a quitté le studio : la prise est jetée. */
  discarded: boolean;
}

/**
 * Enregistrement des prises (mission B5).
 *
 * ```text
 * Entrée live ─┬─ avec effets (fin de chaîne) ─┐
 *              └─ son brut (après le gain) ────┴─→ MediaStreamDestination → MediaRecorder → WebM/Opus
 * ```
 *
 * - REC lance la lecture si elle est arrêtée : on joue par-dessus le morceau.
 * - Arrêter (REC, Pause ou Stop du transport) termine la prise. Elle est décodée,
 *   calée sur le morceau, puis ajoutée au studio comme piste `recording` : elle est
 *   jouée et mixée comme les autres.
 * - Calage : la prise commence à la position du départ, moins la latence annoncée
 *   par le navigateur : sortie (on entend le morceau en retard) et entrée (le son
 *   de l'instrument arrive en retard). Ce qui reste se règle à la main : chaque
 *   prise se décale par pas de 10 ms, et le dernier décalage choisi est appliqué
 *   aux prises suivantes (il dépend de la carte son, pas de la prise).
 * - La prise garde la vitesse et la tonalité de l'enregistrement : le moteur la
 *   joue telle quelle, même si le morceau est ralenti ou transposé.
 * - La prise peut être envoyée à la bibliothèque avec l'upload existant
 *   (`TrackService.upload`), dans le format compressé de `MediaRecorder`.
 */
@Injectable({ providedIn: 'root' })
export class RecordingService {
  private readonly live = inject(LiveInputService);
  private readonly engine = inject(PlaybackEngineService);
  private readonly studio = inject(StudioStore);
  private readonly tracks = inject(TrackService);

  readonly status = signal<RecordingStatus>('idle');
  readonly source = signal<RecordingSource>('wet');
  readonly error = signal('');
  readonly takes = signal<Take[]>([]);
  /** Durée de la prise en cours, en secondes. */
  readonly elapsed = signal(0);
  readonly isRecording = computed(() => this.status() === 'recording');
  /** L'enregistrement suppose l'entrée live ouverte. */
  readonly canRecord = computed(() => this.live.output() !== null && this.status() === 'idle');
  /**
   * Décalage appliqué aux nouvelles prises, en millisecondes : celui de la dernière
   * prise réglée à la main. Retenu d'une visite à l'autre, comme un réglage de la carte son.
   */
  readonly calibrationMs = signal(readCalibration());

  private active: ActiveRecording | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private takeNumber = 0;

  constructor() {
    // Pause ou Stop du transport : la prise se termine avec la lecture.
    effect(() => {
      const playing = this.engine.isPlaying();
      untracked(() => {
        if (!playing && this.status() === 'recording') {
          this.stop();
        }
      });
    });
    // Entrée coupée ou changée pendant la prise : on garde ce qui a été enregistré.
    effect(() => {
      const output = this.live.output();
      untracked(() => {
        if (this.active && this.active.tapped !== output && this.active.tapped !== this.live.dryOutput()) {
          this.stop();
        }
      });
    });
    // Une prise retirée du studio n'est plus proposée à l'envoi.
    effect(() => {
      const ids = new Set(this.studio.tracks().map((track) => track.id));
      untracked(() => {
        const takes = this.takes();
        if (takes.some((take) => !ids.has(take.id))) {
          this.takes.set(takes.filter((take) => ids.has(take.id)));
        }
      });
    });
  }

  setSource(source: RecordingSource): void {
    if (this.status() === 'idle') {
      this.source.set(source);
    }
  }

  async toggle(): Promise<void> {
    if (this.status() === 'recording') {
      this.stop();
    } else {
      await this.start();
    }
  }

  /** Démarre une prise sur l'entrée live, et la lecture si elle est arrêtée. */
  async start(): Promise<void> {
    if (this.status() !== 'idle') {
      return;
    }
    this.error.set('');
    const source = this.source();
    const tapped = source === 'wet' ? this.live.output() : this.live.dryOutput();
    if (!tapped) {
      this.error.set('Active l’entrée live pour enregistrer.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      this.error.set('Ce navigateur ne sait pas enregistrer le son (MediaRecorder absent).');
      return;
    }

    const context = tapped.context as AudioContext;
    let recorder: MediaRecorder;
    let destination: MediaStreamAudioDestinationNode;
    try {
      destination = context.createMediaStreamDestination();
      tapped.connect(destination);
      const mimeType = pickRecordingMimeType((type) => MediaRecorder.isTypeSupported(type));
      recorder = new MediaRecorder(destination.stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: RECORDING_BITS_PER_SECOND,
      });
    } catch (error) {
      console.error('[Recording] Enregistrement impossible', error);
      this.error.set('Impossible de démarrer l’enregistrement dans ce navigateur.');
      return;
    }

    // On joue par-dessus le morceau : la lecture démarre avec la prise.
    if (!this.engine.isPlaying()) {
      await this.engine.play();
    }

    const active: ActiveRecording = {
      recorder,
      destination,
      tapped,
      chunks: [],
      source,
      startPosition: this.engine.positionNow(),
      rate: this.studio.mixer().playbackRate,
      latency: recordingLatency(context, this.live.inputLatency()),
      context,
      discarded: false,
    };
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        active.chunks.push(event.data);
      }
    };
    recorder.onstop = () => void this.finish(active);
    recorder.onerror = (event) => {
      console.error('[Recording] Erreur de MediaRecorder', event);
      this.error.set('L’enregistrement s’est interrompu.');
    };
    this.active = active;
    recorder.start(RECORDER_TIMESLICE_MS);
    this.status.set('recording');
    this.elapsed.set(0);
    const startedAt = context.currentTime;
    this.timer = setInterval(() => this.elapsed.set(Math.max(0, context.currentTime - startedAt)), 200);
  }

  /** Termine la prise en cours ; elle est ajoutée au studio dès qu'elle est décodée. */
  stop(): void {
    const active = this.active;
    if (!active || this.status() !== 'recording') {
      return;
    }
    this.clearTimer();
    this.status.set('processing');
    if (active.recorder.state !== 'inactive') {
      active.recorder.stop(); // `onstop` appellera `finish`.
    } else {
      void this.finish(active);
    }
  }

  /** Quitter le studio : arrête tout, sans ajouter la prise en cours. Les prises sont oubliées. */
  reset(): void {
    const active = this.active;
    if (active) {
      active.discarded = true;
      if (active.recorder.state !== 'inactive') {
        active.recorder.stop();
      }
      this.release(active);
    }
    this.active = null;
    this.clearTimer();
    this.status.set('idle');
    this.elapsed.set(0);
    this.error.set('');
    this.takes.set([]);
    this.takeNumber = 0;
  }

  /** Retire une prise du studio (et de la liste des prises). */
  removeTake(id: string): void {
    this.studio.removeTrack(id);
    this.takes.update((takes) => takes.filter((take) => take.id !== id));
  }

  /**
   * Décale une prise de `deltaMs` millisecondes (négatif : plus tôt). Le décalage
   * devient celui des prochaines prises.
   */
  nudgeTake(id: string, deltaMs: number): void {
    const take = this.takes().find((item) => item.id === id);
    if (take) {
      this.setNudge(take, take.nudgeMs + deltaMs);
    }
  }

  /** Remet une prise à la position calculée automatiquement. */
  resetNudge(id: string): void {
    const take = this.takes().find((item) => item.id === id);
    if (take) {
      this.setNudge(take, 0);
    }
  }

  private setNudge(take: Take, nudgeMs: number): void {
    const value = Math.round(Math.min(MAX_NUDGE_MS, Math.max(-MAX_NUDGE_MS, nudgeMs)));
    const track = this.studio.tracks().find((item) => item.id === take.id);
    if (!track) {
      return;
    }
    this.updateTake(take.id, { nudgeMs: value });
    this.studio.addTrack({ ...track, startAt: take.startAt + nudgeToSongSeconds(value, take.recordedRate) });
    this.calibrationMs.set(value);
    storeCalibration(value);
  }

  /** Envoie la prise à la bibliothèque, avec l'upload existant. */
  saveTake(id: string, songTitle: string): void {
    const take = this.takes().find((item) => item.id === id);
    if (!take || take.save === 'saving' || take.save === 'saved') {
      return;
    }
    if (take.blob.size > MAX_UPLOAD_BYTES) {
      this.updateTake(id, { save: 'error', error: 'Prise trop longue pour la bibliothèque (25 Mo maximum).' });
      return;
    }
    const type = baseMimeType(take.blob.type);
    const song = stripAudioExtension(songTitle) || 'Studio';
    const title = `${song} — ${take.name}`;
    const fileName = `${asciiFileName(`${song} - ${take.name}`)}.${extensionFor(type)}`;
    const file = new File([take.blob], fileName, { type });
    this.updateTake(id, { save: 'saving', progress: 0, error: '' });
    this.tracks.upload(file, title).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress && event.total) {
          this.updateTake(id, { progress: Math.round((event.loaded / event.total) * 100) });
        } else if (event.type === HttpEventType.Response) {
          console.log('[Recording] Prise enregistrée dans la bibliothèque', event.body?.id);
          this.updateTake(id, { save: 'saved', progress: 100 });
        }
      },
      error: (uploadError: unknown) => {
        console.error('[Recording] Envoi de la prise impossible', uploadError);
        this.updateTake(id, {
          save: 'error',
          error: apiErrorMessage(uploadError, 'Envoi de la prise impossible.'),
        });
      },
    });
  }

  /** Décode la prise, la cale sur le morceau et l'ajoute au studio. */
  private async finish(active: ActiveRecording): Promise<void> {
    this.release(active);
    if (active.discarded) {
      return;
    }
    if (this.active === active) {
      this.active = null;
    }
    try {
      const blob = new Blob(active.chunks, { type: active.recorder.mimeType || active.chunks[0]?.type || 'audio/webm' });
      if (blob.size === 0) {
        throw new Error('Prise vide');
      }
      const decoded = await active.context.decodeAudioData(await blob.arrayBuffer());
      const startAt = takeStartAt(active.startPosition, active.latency, active.rate);
      const nudgeMs = this.calibrationMs();
      const number = ++this.takeNumber;
      const take: Take = {
        id: `take-${Date.now()}-${number}`,
        name: `Prise ${number}`,
        duration: decoded.duration,
        startAt,
        recordedRate: active.rate,
        nudgeMs,
        source: active.source,
        blob,
        save: 'unsaved',
        progress: 0,
        error: '',
      };
      // La prise reste telle qu'enregistrée : le moteur la place et la joue à sa vitesse d'origine.
      this.studio.addTrack({
        id: take.id,
        name: take.name,
        kind: 'recording',
        buffer: decoded,
        startAt: startAt + nudgeToSongSeconds(nudgeMs, active.rate),
        recordedRate: active.rate,
      });
      this.takes.update((takes) => [...takes, take]);
    } catch (error) {
      console.error('[Recording] Prise illisible', error);
      this.error.set('La prise n’a pas pu être lue : rien n’a été enregistré.');
    } finally {
      this.status.set('idle');
      this.elapsed.set(0);
    }
  }

  private release(active: ActiveRecording): void {
    try {
      active.tapped.disconnect(active.destination);
    } catch {
      // Déjà débranchée (entrée coupée entre-temps).
    }
    for (const track of active.destination.stream.getTracks()) {
      track.stop();
    }
  }

  private updateTake(id: string, change: Partial<Take>): void {
    this.takes.update((takes) => takes.map((take) => (take.id === id ? { ...take, ...change } : take)));
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

function readCalibration(): number {
  try {
    const value = Number(typeof localStorage !== 'undefined' ? localStorage.getItem(CALIBRATION_KEY) : 0);
    return Number.isFinite(value) ? Math.min(MAX_NUDGE_MS, Math.max(-MAX_NUDGE_MS, Math.round(value))) : 0;
  } catch {
    return 0;
  }
}

function storeCalibration(value: number): void {
  try {
    localStorage.setItem(CALIBRATION_KEY, String(value));
  } catch {
    // Stockage refusé : le réglage vaut pour cette visite.
  }
}
