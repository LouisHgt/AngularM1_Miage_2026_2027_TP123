import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RecordingSource, RecordingStatus, Take } from '../../shared/models/recording.model';
import { RecordingService } from '../../shared/services/recording.service';
import { SILENT_LEVELS } from '../../shared/models/audio-levels.model';
import { InputDevice, LIVE_INPUT_ID, LiveInputStatus } from '../../shared/models/live-input.model';
import { LiveInputService } from '../../shared/services/live-input.service';
import { StudioStore } from '../../shared/services/studio.store';
import { LiveInputPanelComponent } from './live-input-panel';

/** Faux service : des Signals que le test règle, et des actions espionnées. */
function fakeLiveInput() {
  return {
    status: signal<LiveInputStatus>('off'),
    error: signal(''),
    devices: signal<InputDevice[]>([]),
    deviceId: signal<string | null>(null),
    switching: signal(false),
    monitoring: signal(false),
    monitorVolume: signal(1),
    inputGain: signal(1),
    latencyMs: signal<number | null>(null),
    inputLatency: signal(0),
    start: vi.fn(async () => undefined),
    stop: vi.fn(),
    selectDevice: vi.fn(async () => undefined),
    toggleMonitoring: vi.fn(),
    setInputGain: vi.fn(),
    setMonitorVolume: vi.fn(),
    readLevels: () => SILENT_LEVELS,
  };
}

/** Faux service d'enregistrement (B5). */
function fakeRecording() {
  const status = signal<RecordingStatus>('idle');
  return {
    status,
    source: signal<RecordingSource>('wet'),
    error: signal(''),
    takes: signal<Take[]>([]),
    elapsed: signal(0),
    isRecording: computed(() => status() === 'recording'),
    toggle: vi.fn(async () => undefined),
    setSource: vi.fn(),
    saveTake: vi.fn(),
    removeTake: vi.fn(),
    calibrationMs: signal(0),
    nudgeTake: vi.fn(),
    resetNudge: vi.fn(),
  };
}

const take = (change: Partial<Take> = {}): Take => ({
  id: 'take-1',
  name: 'Prise 1',
  duration: 75,
  startAt: 10,
  recordedRate: 1,
  nudgeMs: 0,
  source: 'wet',
  blob: new Blob(),
  save: 'unsaved',
  progress: 0,
  error: '',
  ...change,
});

describe('LiveInputPanelComponent', () => {
  let fixture: ComponentFixture<LiveInputPanelComponent>;
  let live: ReturnType<typeof fakeLiveInput>;
  let recording: ReturnType<typeof fakeRecording>;
  let toggles: number;

  const query = <T extends Element = HTMLElement>(selector: string) =>
    fixture.nativeElement.querySelector(selector) as T | null;
  const buttonNamed = (text: string) =>
    [...fixture.nativeElement.querySelectorAll('button')].find(
      (button: HTMLButtonElement) =>
        button.textContent?.includes(text) || button.getAttribute('aria-label')?.includes(text),
    ) as HTMLButtonElement | undefined;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    live = fakeLiveInput();
    recording = fakeRecording();
    TestBed.configureTestingModule({
      imports: [LiveInputPanelComponent],
      providers: [
        { provide: LiveInputService, useValue: live },
        { provide: RecordingService, useValue: recording },
      ],
    });
    fixture = TestBed.createComponent(LiveInputPanelComponent);
    toggles = 0;
    fixture.componentInstance.toggleEffects.subscribe(() => toggles++);
    await fixture.whenStable();
  });

  const activate = async (devices: InputDevice[] = [{ id: 'usb', label: 'Interface USB' }]) => {
    live.devices.set(devices);
    live.deviceId.set(devices[0]?.id ?? null);
    live.status.set('on');
    await fixture.whenStable();
  };

  it('coupée : explique et propose d’activer l’entrée', () => {
    expect(query('.hint')?.textContent).toContain('autorisation');
    buttonNamed('Activer')!.click();
    expect(live.start).toHaveBeenCalled();
  });

  it('pendant la demande d’autorisation, le bouton attend', async () => {
    live.status.set('starting');
    await fixture.whenStable();
    const button = buttonNamed('Autorisation')!;
    expect(button.disabled).toBe(true);
  });

  it('affiche l’erreur en alerte', async () => {
    live.status.set('error');
    live.error.set('Accès à l’entrée audio refusé.');
    await fixture.whenStable();
    expect(query('[role="alert"]')?.textContent).toContain('refusé');
    // On peut réessayer.
    expect(buttonNamed('Activer')).toBeDefined();
  });

  it('active : liste les entrées et change d’entrée', async () => {
    await activate([
      { id: 'usb', label: 'Interface USB' },
      { id: 'mic', label: 'Micro intégré' },
    ]);
    const select = query<HTMLSelectElement>('select')!;
    expect([...select.options].map((option) => option.textContent)).toEqual(['Interface USB', 'Micro intégré']);
    select.value = 'mic';
    select.dispatchEvent(new Event('change'));
    expect(live.selectDevice).toHaveBeenCalledWith('mic');
  });

  it('la liste montre l’entrée réellement utilisée, même quand la liste arrive après l’ouverture', async () => {
    // Ouverture sur l'entrée par défaut : le navigateur donne l'identifiant réel (« usb »),
    // puis la liste des entrées arrive, avec « Par défaut » en premier.
    live.deviceId.set('usb');
    live.status.set('on');
    await fixture.whenStable();
    live.devices.set([
      { id: 'default', label: 'Par défaut - Interface USB' },
      { id: 'usb', label: 'Interface USB' },
      { id: 'mic', label: 'Micro intégré' },
    ]);
    await fixture.whenStable();
    const select = query<HTMLSelectElement>('select')!;
    expect(select.value).toBe('usb');
    expect(select.selectedOptions[0].textContent).toBe('Interface USB');

    // Changement d'entrée : la liste suit.
    live.deviceId.set('mic');
    await fixture.whenStable();
    expect(select.value).toBe('mic');
  });

  it('pendant un changement d’entrée, les réglages restent affichés et la liste attend', async () => {
    await activate([
      { id: 'usb', label: 'Interface USB' },
      { id: 'mic', label: 'Micro intégré' },
    ]);
    const select = query<HTMLSelectElement>('select')!;
    live.switching.set(true);
    live.status.set('starting');
    live.deviceId.set('mic');
    await fixture.whenStable();
    expect(query<HTMLSelectElement>('select')).toBe(select);
    expect(select.disabled).toBe(true);
    expect(select.value).toBe('mic');
    expect(buttonNamed('Activer')).toBeUndefined();
  });

  it('active : montre le vu-mètre d’entrée', async () => {
    await activate();
    expect(query('app-vu-meter [role="img"]')?.getAttribute('aria-label')).toContain('Entrée');
  });

  it('le bouton Écoute reflète l’état, et le casque est conseillé quand elle est active', async () => {
    await activate();
    const monitor = buttonNamed('Écoute')!;
    expect(monitor.getAttribute('aria-pressed')).toBe('false');
    expect(query('.warning')).toBeNull();
    monitor.click();
    expect(live.toggleMonitoring).toHaveBeenCalled();

    live.monitoring.set(true);
    await fixture.whenStable();
    expect(monitor.getAttribute('aria-pressed')).toBe('true');
    expect(query('.warning')?.textContent).toContain('casque');
  });

  it('FX demande l’ouverture de la chaîne d’entrée et résume les effets actifs', async () => {
    await activate();
    expect(query('.chain')?.textContent).toContain('EQ graphique');
    expect(query('.chain')?.textContent).not.toContain('Distorsion');

    const store = TestBed.inject(StudioStore);
    store.toggleEffectBypass(LIVE_INPUT_ID, `${LIVE_INPUT_ID}:distortion`);
    await fixture.whenStable();
    expect(query('.chain')?.textContent).toContain('EQ graphique ▸ Distorsion');

    buttonNamed('Effets de l’entrée live')!.click();
    expect(toggles).toBe(1);
  });

  it('Couper ferme l’entrée', async () => {
    await activate();
    buttonNamed('Couper')!.click();
    expect(live.stop).toHaveBeenCalled();
  });

  describe('enregistrement (B5)', () => {
    it('REC n’apparaît qu’avec l’entrée active, et lance la prise', async () => {
      expect(buttonNamed('REC')).toBeUndefined();
      await activate();
      const rec = buttonNamed('REC')!;
      expect(rec.getAttribute('aria-pressed')).toBe('false');
      rec.click();
      expect(recording.toggle).toHaveBeenCalled();
    });

    it('pendant la prise : bouton Arrêter, durée, et choix du son verrouillé', async () => {
      await activate();
      recording.status.set('recording');
      recording.elapsed.set(65);
      await fixture.whenStable();
      const stop = buttonNamed('Arrêter')!;
      expect(stop.getAttribute('aria-pressed')).toBe('true');
      expect(query('.rec-time')?.textContent).toContain('1:05');
      expect(query<HTMLSelectElement>('.source select')!.disabled).toBe(true);
    });

    it('le choix « son brut » est transmis au service', async () => {
      await activate();
      const select = query<HTMLSelectElement>('.source select')!;
      select.value = 'dry';
      select.dispatchEvent(new Event('change'));
      expect(recording.setSource).toHaveBeenCalledWith('dry');
    });

    it('prévient qu’avec une boucle, seul le premier passage de la prise sera calé', async () => {
      await activate();
      expect(query('.record + .warning')).toBeNull();
      const store = TestBed.inject(StudioStore);
      store.setLoop(5, 10, 60);
      await fixture.whenStable();
      expect(fixture.componentInstance.placementWarning()).toContain('Boucle');
    });

    it('explique que la prise n’aura ni la vitesse ni la tonalité du morceau', async () => {
      await activate();
      expect(query('.notice')).toBeNull();
      const store = TestBed.inject(StudioStore);
      store.setPlaybackRate(0.8);
      store.setSemitones(-2);
      await fixture.whenStable();
      const notice = query('.notice')?.textContent ?? '';
      expect(notice).toContain('vitesse 80 %');
      expect(notice).toContain('tonalité -2');
      expect(notice).toContain('sans ces réglages');
      expect(fixture.componentInstance.placementWarning()).toBe('');
    });

    it('décale une prise plus tôt ou plus tard, et la remet à 0', async () => {
      recording.takes.set([take({ nudgeMs: 20 })]);
      await fixture.whenStable();
      buttonNamed('Avancer Prise 1 de 10 ms')!.click();
      expect(recording.nudgeTake).toHaveBeenCalledWith('take-1', -10);
      buttonNamed('Retarder Prise 1 de 10 ms')!.click();
      expect(recording.nudgeTake).toHaveBeenCalledWith('take-1', 10);
      const value = query<HTMLButtonElement>('.nudge-value')!;
      expect(value.textContent).toContain('+20 ms');
      value.click();
      expect(recording.resetNudge).toHaveBeenCalledWith('take-1');
    });

    it('indique la vitesse d’une prise enregistrée au ralenti, et le décalage des prochaines prises', async () => {
      recording.takes.set([take({ recordedRate: 0.8 })]);
      recording.calibrationMs.set(-30);
      await fixture.whenStable();
      expect(query('.take-name small')?.textContent).toContain('à 80 %');
      expect(query('.calibration')?.textContent).toContain('−30 ms');
    });

    it('liste les prises, même entrée coupée, et les envoie à la bibliothèque avec le titre du morceau', async () => {
      fixture.componentRef.setInput('songTitle', 'Take It To The Limit');
      recording.takes.set([take()]);
      await fixture.whenStable();
      expect(query('.take-name')?.textContent).toContain('Prise 1');
      expect(query('.take-name small')?.textContent).toContain('1:15 · avec effets');

      buttonNamed('Enregistrer Prise 1 dans la bibliothèque')!.click();
      expect(recording.saveTake).toHaveBeenCalledWith('take-1', 'Take It To The Limit');
      buttonNamed('Retirer Prise 1 du studio')!.click();
      expect(recording.removeTake).toHaveBeenCalledWith('take-1');
    });

    it('montre l’envoi en cours, la réussite et l’erreur d’une prise', async () => {
      recording.takes.set([take({ save: 'saving', progress: 40 })]);
      await fixture.whenStable();
      const save = query<HTMLButtonElement>('.take .save')!;
      expect(save.textContent).toContain('40 %');
      expect(save.disabled).toBe(true);

      recording.takes.set([take({ save: 'saved' })]);
      await fixture.whenStable();
      expect(query('.take .save')?.textContent).toContain('Dans la bibliothèque');

      recording.takes.set([take({ save: 'error', error: 'Envoi impossible.' })]);
      await fixture.whenStable();
      expect(query('.take [role="alert"]')?.textContent).toContain('Envoi impossible');
      expect(query<HTMLButtonElement>('.take .save')!.disabled).toBe(false);
    });
  });

  it('affiche la latence de sortie quand le navigateur la donne', async () => {
    await activate();
    live.latencyMs.set(42);
    await fixture.whenStable();
    expect(query('.latency')?.textContent).toContain('42 ms');
    expect(query('.latency')?.textContent).not.toContain('entrée');
    live.inputLatency.set(0.012);
    await fixture.whenStable();
    expect(query('.latency')?.textContent).toContain('entrée 12 ms');
  });
});
