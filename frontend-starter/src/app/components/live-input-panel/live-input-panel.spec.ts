import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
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
    start: vi.fn(async () => undefined),
    stop: vi.fn(),
    selectDevice: vi.fn(async () => undefined),
    toggleMonitoring: vi.fn(),
    setInputGain: vi.fn(),
    setMonitorVolume: vi.fn(),
    readLevels: () => SILENT_LEVELS,
  };
}

describe('LiveInputPanelComponent', () => {
  let fixture: ComponentFixture<LiveInputPanelComponent>;
  let live: ReturnType<typeof fakeLiveInput>;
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
    TestBed.configureTestingModule({
      imports: [LiveInputPanelComponent],
      providers: [{ provide: LiveInputService, useValue: live }],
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

  it('affiche la latence de sortie quand le navigateur la donne', async () => {
    await activate();
    live.latencyMs.set(42);
    await fixture.whenStable();
    expect(query('.latency')?.textContent).toContain('42 ms');
  });
});
