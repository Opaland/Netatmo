// #794: « Votre nouveau tarif » (⚙ Contrat et prix), loaded on demand, only with the flag of the meta.
import { datasetDoc, ds } from '../app';
import { loadTariffNote } from '../data';
import { tariffNoteHtml, tariffNoteOf } from '../tariff-note';
import { html } from '../trusted';
import { lastDay } from '../ui';

const noteDoc = datasetDoc((d) => loadTariffNote(d));

export function mountTariffNote(el: HTMLElement | null) {
  if (!el?.isConnected || !ds?.meta.has_tariff_note) return;
  const doc = noteDoc.get(ds, () => mountTariffNote(el));
  if (noteDoc.status(ds) === 'failed') {
    el.innerHTML = html(`<section class="card" id="tariff-note"><h2>Votre nouveau tarif</h2><p class="hint muted">${navigator.onLine ? 'L’explication n’a pas pu être lue.' : 'Disponible au prochain accès réseau.'}</p></section>`);
    return;
  }
  const note = tariffNoteOf(doc);
  el.innerHTML = html(note ? tariffNoteHtml(note, lastDay()) : '');
}
