import { inputErrorMessage } from './media-error';

const domError = (name: string) => new DOMException('détail technique', name);

describe('inputErrorMessage', () => {
  it('explique comment autoriser le micro après un refus', () => {
    expect(inputErrorMessage(domError('NotAllowedError'))).toContain('refusé');
    expect(inputErrorMessage(domError('NotAllowedError'))).toContain('barre d’adresse');
  });

  it('distingue l’absence de carte son, l’entrée occupée et l’entrée disparue', () => {
    expect(inputErrorMessage(domError('NotFoundError'))).toContain('Aucune entrée audio');
    expect(inputErrorMessage(domError('NotReadableError'))).toContain('autre application');
    expect(inputErrorMessage(domError('OverconstrainedError'))).toContain('plus disponible');
  });

  it('signale une page non sécurisée', () => {
    expect(inputErrorMessage(domError('SecurityError'))).toContain('https');
  });

  it('accepte une Error ordinaire portant le même nom', () => {
    const error = new Error('refus');
    error.name = 'NotAllowedError';
    expect(inputErrorMessage(error)).toContain('refusé');
  });

  it('a un message générique pour le reste, sans recopier le détail technique', () => {
    expect(inputErrorMessage('oups')).toBe('Impossible d’ouvrir l’entrée audio.');
    expect(inputErrorMessage(domError('UnknownError'))).not.toContain('détail technique');
  });
});
