import { ComponentFixture, TestBed } from '@angular/core/testing';
import { StudioStore } from '../../shared/services/studio.store';
import { EffectsPanelComponent } from './effects-panel';

describe('EffectsPanelComponent', () => {
  let fixture: ComponentFixture<EffectsPanelComponent>;
  let store: StudioStore;

  beforeEach(async () => {
    fixture = TestBed.createComponent(EffectsPanelComponent);
    fixture.componentRef.setInput('trackId', 'voix');
    fixture.componentRef.setInput('trackName', 'Voix');
    store = TestBed.inject(StudioStore);
    await fixture.whenStable();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const titles = () => [...element().querySelectorAll('h3')].map((title) => title.textContent?.trim());
  const button = (label: string) => element().querySelector(`[aria-label="${label}"]`) as HTMLButtonElement;
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };

  it('affiche l’EQ graphique en premier, sans bouton pour le retirer', () => {
    expect(titles()).toEqual(['1. EQ graphique']);
    expect(element().querySelector('app-eq-curve')).not.toBeNull();
    expect(button('Retirer EQ graphique')).toBeNull();
  });

  it('ajoute l’effet choisi après l’EQ, avec ses boutons rotatifs', async () => {
    const select = element().querySelector('select') as HTMLSelectElement;
    select.value = 'compressor';
    select.dispatchEvent(new Event('change'));
    (element().querySelector('.add button') as HTMLButtonElement).click();
    await render();
    expect(titles()).toEqual(['1. EQ graphique', '2. Compresseur']);
    expect(element().querySelector('[aria-label="Compresseur : Seuil"]')).not.toBeNull();
  });

  it('les flèches de déplacement respectent l’ordre et l’EQ', async () => {
    store.addEffect('voix', 'filter');
    store.addEffect('voix', 'reverb');
    await render();
    expect(button('Monter Filtre').disabled).toBe(true);
    expect(button('Descendre Reverb').disabled).toBe(true);
    button('Descendre Filtre').click();
    await render();
    expect(titles()).toEqual(['1. EQ graphique', '2. Reverb', '3. Filtre']);
  });

  it('contourne et retire un effet', async () => {
    store.addEffect('voix', 'reverb');
    await render();
    button('Activer Reverb').click();
    await render();
    expect(store.trackEffects('voix')[1].bypass).toBe(true);
    expect(button('Activer Reverb').getAttribute('aria-pressed')).toBe('false');
    button('Retirer Reverb').click();
    await render();
    expect(titles()).toEqual(['1. EQ graphique']);
  });

  it('un bouton rotatif règle le paramètre dans le store', async () => {
    store.addEffect('voix', 'filter');
    await render();
    const knob = element().querySelector('[aria-label="Filtre : Résonance"]') as HTMLElement;
    knob.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(store.trackEffects('voix')[1].params['resonance']).toBe(1.1);
  });

  it('numérote les effets en double dans leurs noms accessibles', async () => {
    store.addEffect('voix', 'reverb');
    store.addEffect('voix', 'filter');
    store.addEffect('voix', 'reverb');
    await render();
    expect(button('Retirer Reverb 1')).not.toBeNull();
    expect(button('Retirer Reverb 2')).not.toBeNull();
    expect(button('Retirer Filtre')).not.toBeNull();
    expect(element().querySelector('[aria-label="Reverb 2 : Mélange"]')).not.toBeNull();
    button('Retirer Reverb 1').click();
    await render();
    expect(button('Retirer Reverb')).not.toBeNull();
  });
});
