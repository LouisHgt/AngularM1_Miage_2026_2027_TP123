import { StudioTrack } from '../models/studio-track.model';
import { audibleTrackIds, sameIds } from './audible-tracks';

const tracks = ['original', 'voix', 'batterie'].map(
  (id): StudioTrack => ({ id, name: id, kind: 'stem', buffer: {} as AudioBuffer }),
);

describe('audibleTrackIds', () => {
  it('sans mute ni solo, toutes les pistes sont audibles', () => {
    expect([...audibleTrackIds(tracks, { mutedTrackIds: [], soloTrackIds: [] })]).toEqual([
      'original',
      'voix',
      'batterie',
    ]);
  });

  it('une piste coupée n’est plus audible', () => {
    expect([...audibleTrackIds(tracks, { mutedTrackIds: ['original'], soloTrackIds: [] })]).toEqual([
      'voix',
      'batterie',
    ]);
  });

  it('le solo l’emporte sur tout le reste, même sur le mute', () => {
    const audible = audibleTrackIds(tracks, { mutedTrackIds: ['voix'], soloTrackIds: ['voix'] });
    expect([...audible]).toEqual(['voix']);
  });

  it('ignore un solo sur une piste qui n’existe plus', () => {
    const audible = audibleTrackIds(tracks, { mutedTrackIds: [], soloTrackIds: ['supprimée'] });
    expect(audible.size).toBe(3);
  });

  it('sameIds compare le contenu, pas l’ordre', () => {
    expect(sameIds(new Set(['a', 'b']), new Set(['b', 'a']))).toBe(true);
    expect(sameIds(new Set(['a']), new Set(['a', 'b']))).toBe(false);
  });
});
