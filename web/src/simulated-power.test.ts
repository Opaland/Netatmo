import { describe, expect, it } from 'vitest';
import { simulatedOver } from './offers';

describe('#946 : une puissance simulée est dite dès qu’elle change un chiffre', () => {
  const kva = (d: string) => (d < '2026-08-01' ? 6 : 12);
  const year = ['2026-07-31', '2026-08-01', '2026-11-08'];
  it('égale au contrat du dernier jour, mais pas à celui du début de l’année', () => {
    expect(simulatedOver(12, year, kva)).toBe(true);
    expect(simulatedOver(12, year.slice(1), kva)).toBe(false);
  });
  it('aucune simulation, ou aucun jour : rien à dire', () => {
    expect(simulatedOver(null, year, kva)).toBe(false);
    expect(simulatedOver(9, [], kva)).toBe(false);
  });
});
