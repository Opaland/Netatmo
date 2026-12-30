// S-12.6: tenant mode, a per-device setting. No Linky nor contract of the account holder:
// costs use an average price per kWh entered by the tenant, the Linky cards, the offer
// comparator and the shared contract are hidden with a sentence, and the anonymised report
// can cover the lease only. Kept in its own storage key (not in State): tiny, entry chunk.
// No import of the app: the caller re-renders after setTenant().
import { currentSource, lsKey, sourceKey } from './scope';
import { term } from './lexicon';
import { GEAR } from './icons';

export interface Tenant {
  on: boolean;
  leaseFrom: string | null; // YYYY-MM-DD, start of the lease
  leaseTo: string | null; // YYYY-MM-DD, end of the lease (null = still running)
}

const KEY = lsKey('tenant');
const OFF: Tenant = { on: false, leaseFrom: null, leaseTo: null };
const isDay = (v: unknown): v is string => typeof v === 'string' && /^(19|20)\d{2}-\d{2}-\d{2}$/.test(v);

/** Validated tenant settings (anything unexpected falls back to « off »). */
export function parseTenant(raw: unknown): Tenant {
  if (!raw || typeof raw !== 'object') return { ...OFF };
  const o = raw as Record<string, unknown>;
  const from = isDay(o.leaseFrom) ? o.leaseFrom : null;
  const to = isDay(o.leaseTo) && (!from || o.leaseTo >= from) ? o.leaseTo : null;
  return { on: o.on === true, leaseFrom: from, leaseTo: to };
}

/** #1163: the demo has its own profile: read again when the source opened changes. */
let cached: Tenant | null = null;
let cachedOf = '';
// changed in another tab: read again, or the next change here would put the old lease back
globalThis.window?.addEventListener?.('storage', (e) => e.key === sourceKey(KEY, cachedOf) && (cached = null));
export function tenant(): Tenant {
  if (!cached || cachedOf !== currentSource()) {
    cachedOf = currentSource();
    try {
      cached = parseTenant(JSON.parse(localStorage.getItem(sourceKey(KEY, cachedOf)) ?? 'null'));
    } catch {
      cached = { ...OFF };
    }
  }
  return cached;
}

export function setTenant(patch: Partial<Tenant>) {
  cached = parseTenant({ ...tenant(), ...patch });
  try {
    localStorage.setItem(sourceKey(KEY, cachedOf), JSON.stringify(cached));
  } catch {
    /* storage unavailable: kept for this visit */
  }
}

/** #1167: the end of a lease comes after its start: what is wrong with these dates, null when nothing is. */
export function leaseRefusal(typed: 'leaseFrom' | 'leaseTo', t: Pick<Tenant, 'leaseFrom' | 'leaseTo'>, say: (day: string) => string): string | null {
  if (!t.leaseFrom || !t.leaseTo || t.leaseTo >= t.leaseFrom) return null;
  return typed === 'leaseTo'
    ? `Fin du bail au ${say(t.leaseTo)}, avant son début (${say(t.leaseFrom)}) : date non enregistrée.`
    : `Début du bail au ${say(t.leaseFrom)}, après sa fin (${say(t.leaseTo)}) : date non enregistrée. Changez d’abord la fin.`;
}

/** Lease window clipped to the archive, or null when no lease start is known. */
export function leaseWindow(t: Tenant, first: string, last: string): { from: string; to: string } | null {
  if (!t.leaseFrom) return null;
  const from = t.leaseFrom > first ? t.leaseFrom : first;
  const to = t.leaseTo && t.leaseTo < last ? t.leaseTo : last;
  return from <= to ? { from, to } : null;
}

/** The sentence that replaces a card hidden in tenant mode. */
export function tenantNote(what: string): string {
  return `<section class="card tenant-note"><p class="hint"><span class="tag tag-info">locataire</span> ${what} en mode locataire : ce calcul suppose le compteur Linky et le contrat du titulaire. Vos coûts utilisent votre prix moyen au kWh (${GEAR}Paramètres → Contrat et prix). Réglage : ${GEAR}Paramètres → Foyer et partage.</p></section>`;
}

/** ⚙ Contrat et prix in tenant mode: one average price (and an optional subscription). */
export function tenantPricesForm(base: number | null, sub: number | null, labelledBy: string): string {
  // #746: named by the title of its card, as pricesForm
  return `<fieldset class="prices" aria-labelledby="${labelledBy}">
    <p class="hint muted"><span class="tag tag-info">locataire</span> Un prix moyen par ${term('kwh')}, abonnement compris ou non, tiré de vos factures.</p>
    <label><span>Prix moyen du kWh (€/kWh)</span><input data-price="base" type="number" inputmode="decimal" step="0.0001" min="0" placeholder="ex. 0,2516" value="${base ?? ''}"></label>
    <label><span>Abonnement (€/mois, facultatif)</span><input data-price="sub" type="number" inputmode="decimal" step="0.01" min="0" placeholder="ex. 15,65" value="${sub ?? ''}"></label>
  </fieldset>`;
}
