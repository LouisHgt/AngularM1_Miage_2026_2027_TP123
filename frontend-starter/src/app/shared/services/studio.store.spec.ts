import { MixerState } from '../models/mixer-state.model';
import { StudioTrack } from '../models/studio-track.model';
import { StudioStore } from './studio.store';

const BUFFER = {} as AudioBuffer;

const TRACK: StudioTrack = {
  id: 'track-1',
  name: 'Original',
  kind: 'original',
  buffer: BUFFER,
};

describe('StudioStore', () => {
  it('ajoute et remplace une piste portant le même identifiant', () => {
    const store = new StudioStore();
    store.addTrack(TRACK);
    store.addTrack({ ...TRACK, name: 'Version actualisée' });

    expect(store.tracks()).toHaveLength(1);
    expect(store.tracks()[0].name).toBe('Version actualisée');
  });

  it('supprime une piste et nettoie son état de mixage', () => {
    const store = new StudioStore();
    store.addTrack(TRACK);
    store.mixer.set({
      ...store.mixer(),
      selectedTrackId: TRACK.id,
      playingTrackId: TRACK.id,
      mutedTrackIds: [TRACK.id],
      soloTrackIds: [TRACK.id],
    });

    store.removeTrack(TRACK.id);

    expect(store.tracks()).toEqual([]);
    expect(store.mixer()).toMatchObject({
      selectedTrackId: null,
      playingTrackId: null,
      mutedTrackIds: [],
      soloTrackIds: [],
    });
  });

  it('clear() vide les pistes et réinitialise le mixeur', () => {
    const store = new StudioStore();
    store.addTrack({ id: 'a', name: 'A', kind: 'original', buffer: {} as AudioBuffer });
    store.mixer.update((state: MixerState) => ({ ...state, selectedTrackId: 'a' }));
    store.clear();
    expect(store.tracks()).toEqual([]);
    expect(store.mixer().selectedTrackId).toBeNull();
  });

  it('toggleMute et toggleSolo ajoutent puis retirent la piste', () => {
    const store = new StudioStore();
    store.toggleMute('a');
    store.toggleSolo('a');
    store.toggleSolo('b');
    expect(store.mixer().mutedTrackIds).toEqual(['a']);
    expect(store.mixer().soloTrackIds).toEqual(['a', 'b']);
    store.toggleMute('a');
    store.toggleSolo('a');
    expect(store.mixer().mutedTrackIds).toEqual([]);
    expect(store.mixer().soloTrackIds).toEqual(['b']);
  });

  it('borne le volume entre 0 et 150 % et la balance entre -1 et 1', () => {
    const store = new StudioStore();
    store.setTrackVolume('a', 3);
    store.setTrackPan('a', -4);
    store.setMasterVolume(-1);
    expect(store.mixer().trackVolumes['a']).toBe(1.5);
    expect(store.mixer().trackPans['a']).toBe(-1);
    expect(store.mixer().masterVolume).toBe(0);
  });

  it('removeTrack oublie le volume et la balance de la piste', () => {
    const store = new StudioStore();
    store.addTrack(TRACK);
    store.setTrackVolume(TRACK.id, 0.5);
    store.setTrackPan(TRACK.id, 0.5);
    store.removeTrack(TRACK.id);
    expect(store.mixer().trackVolumes).toEqual({});
    expect(store.mixer().trackPans).toEqual({});
  });

  it('une piste sans réglage a un EQ à plat ; les effets s’ajoutent après', () => {
    const store = new StudioStore();
    expect(store.trackEffects('a').map((effect) => effect.type)).toEqual(['eq']);
    store.addEffect('a', 'reverb');
    store.addEffect('a', 'filter');
    expect(store.trackEffects('a').map((effect) => effect.type)).toEqual(['eq', 'reverb', 'filter']);
    const [first, second] = store.trackEffects('a').slice(1).map((effect) => effect.id);
    expect(first).not.toBe(second);
  });

  it('removeTrack et clear oublient les effets', () => {
    const store = new StudioStore();
    store.addTrack(TRACK);
    store.addEffect(TRACK.id, 'filter');
    store.addEffect('autre', 'filter');
    store.removeTrack(TRACK.id);
    expect(Object.keys(store.effects())).toEqual(['autre']);
    store.clear();
    expect(store.effects()).toEqual({});
  });

  it('poser une boucle l’active ; on peut la couper, la réactiver et l’effacer', () => {
    const store = new StudioStore();
    store.setLoop(30, 10, 100);
    expect(store.mixer()).toMatchObject({ loop: { start: 10, end: 30 }, loopEnabled: true });
    store.toggleLoop();
    expect(store.mixer().loopEnabled).toBe(false);
    store.setLoopPoint('end', 40, 100);
    expect(store.mixer()).toMatchObject({ loop: { start: 10, end: 40 }, loopEnabled: true });
    store.clearLoop();
    expect(store.mixer()).toMatchObject({ loop: null, loopEnabled: false });
  });

  it('une boucle trop courte ou inexistante ne s’active pas', () => {
    const store = new StudioStore();
    expect(store.setLoop(10, 10.01, 100)).toBe(false);
    expect(store.setLoop(10, 20, 100)).toBe(true);
    store.clearLoop();
    store.toggleLoop();
    expect(store.mixer()).toMatchObject({ loop: null, loopEnabled: false });
  });

  it('borne et arrondit la vitesse (50 à 150 %) et la tonalité (demi-tons entiers)', () => {
    const store = new StudioStore();
    store.setPlaybackRate(0.833);
    expect(store.mixer().playbackRate).toBe(0.83);
    store.setPlaybackRate(3);
    expect(store.mixer().playbackRate).toBe(1.5);
    store.setSemitones(-2.6);
    expect(store.mixer().semitones).toBe(-3);
    store.setSemitones(40);
    expect(store.mixer().semitones).toBe(12);
  });
});
