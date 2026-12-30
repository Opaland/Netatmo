// The comparison of the offers named peak / off-peak « votre option » whatever the contract: a home at a single price
// read that its option was the cheapest when it was not its own.
import { describe, expect, it, vi } from 'vitest';
import type { OfferCost } from '../analysis';

vi.mock('../app', () => ({ ds: null, state: {}, onLock: () => undefined, onDatasetLoaded: () => undefined }));
vi.mock('../charts', () => ({ cssVar: () => '', escapeHtml: (s: string) => s, fmtKwh: String }));
vi.mock('../tenant', () => ({ tenant: () => ({ on: false }) }));
const { cheapestText } = await import('./offer-comparison');

const c = (total: number, days = 365): OfferCost => ({ energy: total - 100, subscription: days ? 100 : 0, days });
const said = (costs: Parameters<typeof cheapestText>[0], mine: Parameters<typeof cheapestText>[1]) =>
  cheapestText(costs, mine, 'sur les 12 derniers mois').replace(/<[^>]*>/g, '').replace(/\s/g, ' ');

describe('quelle offre aurait coûté le moins, face à celle du contrat', () => {
  it('au contrat heures pleines / creuses : comme avant', () => {
    expect(said({ base: c(1200), hphc: c(1000), tempo: c(1100) }, 'hphc')).toBe('Votre option heures pleines / creuses a été la moins chère sur les 12 derniers mois.');
    expect(said({ base: c(900), hphc: c(1000), tempo: c(1100) }, 'hphc')).toBe("En Base, vous auriez payé 100 € de moins qu'en heures pleines / creuses sur les 12 derniers mois.");
  });
  it('au contrat Base : l’écart est compté depuis Base', () => {
    expect(said({ base: c(1200), hphc: c(1000), tempo: c(1100) }, 'base')).toBe("En heures pleines / creuses, vous auriez payé 200 € de moins qu'en Base, votre option, sur les 12 derniers mois.");
    expect(said({ base: c(1200), hphc: c(1000), tempo: c(950) }, 'base')).toBe("En Tempo, vous auriez payé 250 € de moins qu'en Base, votre option, sur les 12 derniers mois.");
    expect(said({ base: c(900), hphc: c(1000), tempo: c(950) }, 'base')).toBe('Votre option Base a été la moins chère sur les 12 derniers mois.');
  });
  it('offre inconnue (prix saisis), ou Base non comparée : aucune option dite la vôtre', () => {
    expect(said({ base: c(1200), hphc: c(1000), tempo: c(1100) }, null)).toBe('L’option heures pleines / creuses a été la moins chère sur les 12 derniers mois.');
    expect(said({ base: c(0, 0), hphc: c(1000), tempo: c(1100) }, 'base')).toBe('L’option heures pleines / creuses a été la moins chère sur les 12 derniers mois.');
  });
});
