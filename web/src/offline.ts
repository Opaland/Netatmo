// S-7.12: offline use and data saving.
// The service worker keeps every encrypted file it has served (vite.config.ts, NetworkFirst):
// on Wi-Fi the app also fetches, in the background, the hourly files that only the Analyse
// view loads, so they are there offline. Requests are conditional (cache: 'no-cache' → ETag,
// 304 when unchanged), so an unchanged file is not downloaded again.
import { type Dataset, dataDir } from './data';
import { html } from './trusted';
import { track } from './ready';

// #229: name scoped to the repository at build time (vite.config.ts).
import { DATA_CACHE } from './scope';
export { DATA_CACHE };

const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

interface NetInfo {
  saveData?: boolean;
  type?: string;
  effectiveType?: string;
}

/** Whether background downloads are welcome: not on a metered, slow or "save data" connection. */
export function canPrefetch(c: NetInfo | undefined, online = true): boolean {
  if (!online) return false;
  if (!c) return true;
  if (c.saveData) return false;
  if (c.type === 'cellular') return false;
  return !['slow-2g', '2g', '3g'].includes(c.effectiveType ?? '');
}

// S-1.26: the latest year of per-room half hours too (the Analyse profile prefers them).
const hourlyFiles = (ds: Dataset) => [
  ...(ds.meta.hourly_years ?? []).map((y) => `${dataDir(ds.source)}/${y}.hourly.enc.json`),
  ...(ds.meta.room30_years ?? []).slice(-1).map((y) => `${dataDir(ds.source)}/${y}.room30.enc.json`),
];

/** Warm the service-worker cache with the hourly files (no decryption, nothing kept in memory). */
export function prefetchForOffline(ds: Dataset) {
  const conn = (navigator as Navigator & { connection?: NetInfo }).connection;
  if (!canPrefetch(conn, navigator.onLine)) return;
  const run = () =>
    Promise.all(hourlyFiles(ds).map((url) => fetch(url, { cache: 'no-cache', priority: 'low' } as RequestInit).catch(() => {})));
  const idle = (window as Window & { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  // #260: the view is ready once the prefetch has settled too (the e2e tests count downloads)
  void track(new Promise((done) => (idle ? idle(() => void run().then(done), { timeout: 5000 }) : setTimeout(() => void run().then(done), 3000))));
}

async function cached(url: string): Promise<boolean> {
  try {
    if (!('caches' in window)) return false;
    const cache = await caches.open(DATA_CACHE);
    return !!(await cache.match(new URL(url, location.href).href));
  } catch {
    return false;
  }
}

/** Message for content that could not be loaded: offline it will come back by itself. */
export function unavailable(what: string): string {
  return navigator.onLine ? `${what} indisponibles.` : `${what} : disponible au prochain accès réseau.`;
}

/** #664: what the banner said last (empty: online), so that a redraw of the shell brings it back as it was. */
let said = '';

/** The offline banner as the shell draws it: filled with what it said last, hidden when online. */
export const netStatusHtml = () => `<p class="offline" id="net-status" role="status"${said ? '' : ' hidden'}>${said}</p>`;

/** Fill the offline banner (hidden when online): what can be read without network. */
export async function updateNetStatus(ds: Dataset | null) {
  if (!ds) return;
  if (navigator.onLine) said = '';
  else {
    const files = hourlyFiles(ds);
    const hourly = files.length > 0 && (await Promise.all(files.map(cached))).every(Boolean);
    said = `<strong>Hors ligne.</strong> Disponible sur cet appareil : toutes les vues, données au ${ds.meta.last_day ? dayLabel(ds.meta.last_day) : '—'}${
      files.length ? (hourly ? ', profil horaire compris.' : ' ; profil horaire disponible au prochain accès réseau.') : '.'
    }`;
  }
  // read after the wait: the shell may have been redrawn meanwhile; written only when it changes
  // (a live region rewritten with the same words may be announced again)
  const el = document.getElementById('net-status');
  if (!el) return;
  if (el.innerHTML !== said) el.innerHTML = html(said);
  el.hidden = !said;
}
