// New data since the app was opened. An installed app is resumed, not reopened (#334), so the
// figures read at unlock can be a night or several old. Coming back to the app, `meta` is read
// again (a few kB, encrypted, `no-cache`): when the collection moved on (`meta.updated`), a banner
// offers to show it. Nothing reloads by itself (decision of 10/11: no reload by surprise), and the
// page is not reloaded at all: the documents are read again and the screen is redrawn in place.
import type { Dataset } from './data';

const GAP_MS = 5 * 60_000;

interface Deps {
  /** The dataset on screen, null while locked. */
  current: () => Dataset | null;
  /** `meta.updated` as published now. */
  read: (ds: Dataset) => Promise<string | undefined>;
  /** `mixed`: no newer collection, but a part of the screen may be older than it (#1164). */
  onNewer: (ds: Dataset, mixed: boolean) => void;
  now?: () => number;
}

/** The check, without the DOM (src/new-data.test.ts drives it with fakes). */
export function createDataWatch({ current, read, onNewer, now = Date.now }: Deps) {
  let last = -Infinity;
  return {
    async check() {
      const ds = current();
      if (!ds || now() - last < GAP_MS) return;
      // taken before the read: two returns at once read once
      last = now();
      // offline, or a file half published: the next return tries again (#1125)
      const updated = await read(ds).catch(() => {
        last = -Infinity;
        return undefined;
      });
      if (current() !== ds || !updated) return;
      // #1164: same collection, but a part of the screen came from the older copy of this device
      // (offered once: a document slow each time would bring the banner back for ever)
      if (updated > ds.meta.updated) onNewer(ds, false);
      else if (ds.reading?.mixed && !ds.reading.refreshed && updated === ds.meta.updated) onNewer(ds, true);
    },
  };
}

/**
 * « Actualiser »: the documents are read again with the same key. The documents read on demand are
 * cached under that key, so they are forgotten before the redraw, or the screen would keep them.
 * #1164: a reading answered, even in part, from the copy of this device is a failure: the screen stays
 * as it was and the banner offers to try again (the worker goes on downloading meanwhile). Unless that
 * copy is of a newer collection than the screen: shown, and « Actualiser » stays offered for the rest.
 */
export async function refreshData(
  shown: Dataset,
  { current, load, forget, show }: { current: () => Dataset | null; load: (ds: Dataset) => Promise<Dataset>; forget: () => void; show: (ds: Dataset) => void },
) {
  const next = await load(shown);
  if (current() !== shown) return; // locked meanwhile: nothing to redraw
  const { reading } = next;
  const newer = (next.meta.updated ?? '') > (shown.meta.updated ?? '');
  if (reading?.mixed || (reading?.metaKept && !newer)) throw new Error('copie de cet appareil');
  if (reading?.metaKept) reading.mixed = true;
  else if (reading && !newer) reading.refreshed = true;
  forget();
  show(next);
}

// ------------------------------------------------------------------ banner (outside #app)
const ID = 'data-banner';

export function hideNewDataBanner(doc: Document = document) {
  doc.getElementById(ID)?.remove();
}

/** « Actualiser » runs `apply`; a failure (the network just left) keeps the banner and says so. */
export function showNewDataBanner(apply: () => Promise<void>, mixed = false, doc: Document = document) {
  if (doc.getElementById(ID)) return;
  const box = doc.createElement('div');
  box.id = ID;
  box.className = 'update-banner';
  box.setAttribute('role', 'status');
  const p = doc.createElement('p');
  const strong = doc.createElement('strong');
  strong.textContent = mixed ? 'Une partie des données affichées est peut-être ancienne.' : 'De nouvelles données sont arrivées.';
  p.append(strong);
  const b = doc.createElement('button');
  b.type = 'button';
  b.className = 'btn primary';
  b.id = 'data-refresh';
  b.textContent = 'Actualiser';
  b.addEventListener('click', () => {
    b.disabled = true;
    b.textContent = 'Actualisation…';
    apply().then(
      () => box.remove(),
      () => {
        strong.textContent = `Actualisation impossible. Réessayez ${navigator.onLine === false ? 'une fois en ligne' : 'dans un instant'}.`;
        b.disabled = false;
        b.textContent = 'Actualiser';
      },
    );
  });
  box.append(p, b);
  doc.body.insertBefore(box, doc.getElementById('app'));
}
