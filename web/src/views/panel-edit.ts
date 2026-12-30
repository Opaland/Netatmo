// #1054 (first slice of #349): ⚙ Mon logement → « Tableau électrique », the entry: boards, rows
// (one residual-current device each) and breakers, each with its rating, its use, the room it
// supplies and whether it is usually switched off. A room whose heating circuits are all noted off
// reads « coupée au tableau » (panel.ts cutRooms). Each change is applied on this device at once
// (draft sealed with the data key, panel-state.ts); « Enregistrer pour le foyer » seals the panel in
// the repository secret ELECTRIC_PANEL_JSON (never readable back), copied encrypted by the next
// collection. Loaded on demand; the rows are folded, ⚙ Mon logement is long already.
import { ds, rawDataset } from '../app';
import { alert } from '../components';
import { MAX_NAME, cleanName } from '../floorplan';
import { andList, plural } from '../glossary';
import { type Breaker, MAX_BOARDS, MAX_BREAKERS, MAX_ROWS, type Panel, RATINGS, RCD_TYPES, type Row, USES, type Use, breakersOf, cutRooms, panelJson, parsePanel, rename } from '../panel';
import { hasToken, putSecret } from '../settings';
import { scopeTag } from './settings';
import { coverageHtml } from './panel-coverage-view';
import { html } from '../trusted';
import { esc } from '../ui';
import { secretWhere, tokenHint } from './household-secret';
import { PANEL_SECRET, currentPanel, panelDraft, panelFull, panelPersisted, panelToSend, setPanelDraft, sharedPanel } from './panel-state';
import '../simulators.css';
import '../panel.css';

let message: { ok: boolean; text: string } | null = null;
/** The rows open, « board-row »: kept across redraws. */
const open = new Set<string>();

const rooms = () => (rawDataset() ?? ds)!.meta.rooms.filter((r) => r.category === 'heating' || r.category === 'water_heater');
const working = (): Panel => parsePanel(currentPanel()) ?? { boards: [] };
/** The panel as the rows of the card show it: a gesture names a place in it (#1190: another tab may have changed the draft since). */
let shown: Panel = { boards: [] };
const asShown = (): Panel => parsePanel(shown) ?? { boards: [] };
const newBreaker = (): Breaker => ({ label: '', amps: 0, use: 'autre', room: '', off: false });
const newRow = (): Row => ({ rcd: '', breakers: [newBreaker()] });

const options = (list: [string, string][], value: string) => list.map(([v, l]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(l)}</option>`).join('');

function breakerHtml(c: Breaker, b: number, r: number, i: number): string {
  const id = `pn-${b}-${r}-${i}`;
  const at = `data-pn-at="${b}-${r}-${i}"`;
  const known = rooms().map((x): [string, string] => [x.id, x.name]);
  // a room that left the account stays chosen: redrawing must not lose it
  if (c.room && !known.some(([v]) => v === c.room)) known.push([c.room, 'Pièce inconnue']);
  return `<fieldset class="prices"><legend>Disjoncteur ${i + 1}</legend>
    <label>Nom du circuit <input type="text" id="${id}-label" ${at} data-pn-f="label" value="${esc(c.label)}" maxlength="${MAX_NAME}"></label>
    <label>Calibre <select id="${id}-amps" ${at} data-pn-f="amps">${options([['0', 'Non renseigné'], ...RATINGS.map((a): [string, string] => [String(a), `${a} A`])], String(c.amps))}</select></label>
    <label>Usage <select id="${id}-use" ${at} data-pn-f="use">${options(Object.entries(USES), c.use)}</select></label>
    <label>Pièce alimentée <select id="${id}-room" ${at} data-pn-f="room">${options([['', 'Aucune en particulier'], ...known], c.room)}</select></label>
    <label class="radio"><input type="checkbox" id="${id}-off" ${at} data-pn-f="off"${c.off ? ' checked' : ''}> Coupé habituellement</label>
    <button type="button" class="link" id="${id}-remove" data-pn-remove="${b}-${r}-${i}" aria-label="Retirer le disjoncteur ${i + 1}">Retirer</button>
  </fieldset>`;
}

function rowSummary(row: Row, r: number): string {
  const off = row.breakers.filter((c) => c.off).length;
  return `Rangée ${r + 1} · ${row.rcd ? `différentiel type ${row.rcd} · ` : ''}${plural(row.breakers.length, 'disjoncteur')}${off ? ` · ${plural(off, 'coupé')}` : ''}`;
}

function boardsHtml(p: Panel): string {
  const full = breakersOf(p).length >= MAX_BREAKERS;
  return p.boards
    .map(
      (board, b) => `<div class="pn-board">
      <div class="controls"><label class="pn-field">Nom du tableau ${b + 1} <input type="text" id="pn-${b}-name" data-pn-board="${b}" value="${esc(board.name)}" maxlength="${MAX_NAME}"></label></div>
      ${board.rows
        .map(
          (row, r) => `<details class="plan-fold" data-pn-row="${b}-${r}"${open.has(`${b}-${r}`) ? ' open' : ''}><summary id="pn-${b}-${r}-summary">${esc(rowSummary(row, r))}</summary>
          <div class="controls"><label class="pn-field">Interrupteur différentiel <select id="pn-${b}-${r}-rcd" data-pn-rcd="${b}-${r}">${options([['', 'Aucun ou non renseigné'], ...RCD_TYPES.map((t): [string, string] => [t, `Type ${t}`])], row.rcd)}</select></label></div>
          ${row.breakers.map((c, i) => breakerHtml(c, b, r, i)).join('')}
          <div class="controls">
            <button type="button" class="btn secondary" id="pn-${b}-${r}-add" data-pn-add="${b}-${r}"${full ? ' disabled' : ''}>Ajouter un disjoncteur</button>
            <button type="button" class="link" id="pn-${b}-${r}-drop" data-pn-drop="${b}-${r}">Retirer la rangée ${r + 1}</button>
          </div></details>`,
        )
        .join('')}
      <div class="controls"><button type="button" class="btn secondary" id="pn-${b}-row" data-pn-add-row="${b}"${full || board.rows.length >= MAX_ROWS ? ' disabled' : ''}>Ajouter une rangée</button></div>
    </div>`,
    )
    .join('');
}

/** What the entry changes, and the save: redrawn alone while a name is typed (the caret stays). */
function statusHtml(repo: string): string {
  const shared = sharedPanel();
  const draft = panelDraft();
  const p = currentPanel();
  const names = new Map(rooms().map((r) => [r.id, r.name]));
  const cut = [...cutRooms(p, rooms())].map((id) => names.get(id)!);
  const state = draft
    ? `Modifié sur cet appareil${shared ? ' : « Enregistrer pour le foyer » le partage' : ' : pas encore partagé avec le foyer'}.`
    : shared
      ? 'Tableau du foyer, enregistré.'
      : '';
  return `${p ? `<p class="hint" id="panel-cut">${cut.length ? `Coupé au tableau : <b>${esc(andList(cut))}</b>. Sans relevé, ${cut.length > 1 ? 'ces pièces sont dites' : 'cette pièce est dite'} « coupée au tableau », pas « hors ligne ».` : 'Aucune pièce n’a tous ses circuits de chauffage notés coupés.'}</p>` : ''}
    ${coverageHtml(p, open.has('coverage'))}
    <p class="hint muted">${panelFull() ? 'Pas gardé sur cet appareil.' : esc(state)}${panelPersisted() ? '' : ' Ce navigateur n’a pas pu le garder : il dure jusqu’au verrouillage.'}</p>
    ${
      draft
        ? `<div class="controls">${hasToken() && repo && !panelFull() ? '<button type="button" class="btn secondary" id="panel-save">Enregistrer pour le foyer</button>' : ''}<button type="button" class="link" id="panel-reset">${shared ? 'Revenir au tableau du foyer' : 'Effacer la saisie'}</button></div>
          <p class="hint muted">${hasToken() && repo ? `${secretWhere(PANEL_SECRET)} le tableau saisi (noms des circuits, pièces).` : tokenHint}</p>`
        : ''
    }
    ${panelFull() ? alert('bad', 'Dernier changement non enregistré', `Avec ce qu’un autre onglet a ajouté, le tableau dépasse ses limites (${MAX_BOARDS} tableaux, ${MAX_ROWS} rangées par tableau, ${MAX_BREAKERS} disjoncteurs). Votre saisie reste affichée ici : retirez une ligne pour qu’elle soit gardée.`) : ''}
    ${message ? alert(message.ok ? 'good' : 'bad', message.text) : ''}`;
}

export function mountPanelEditor(card: HTMLElement, repoOf: () => string) {
  const p = currentPanel();
  shown = working();
  card.innerHTML = html(`<section class="card" id="panel-card" aria-labelledby="panel-title">
    <div class="card-head"><h2 id="panel-title" tabindex="-1">Tableau électrique</h2>${scopeTag('foyer')}</div>
    <p class="hint muted">Notez vos disjoncteurs : une pièce dont le circuit de chauffage est coupé exprès n’est plus dite « hors ligne ».</p>
    ${p ? boardsHtml(p) : ''}
    <div class="controls">${
      !p
        ? '<button type="button" class="btn secondary" id="panel-start">Saisir mon tableau</button>'
        : `<button type="button" class="btn secondary" id="panel-add-board"${p.boards.length >= MAX_BOARDS || breakersOf(p).length >= MAX_BREAKERS ? ' disabled' : ''}>Ajouter un tableau</button>${p.boards.length > 1 ? `<button type="button" class="link" id="panel-drop-board">Retirer le tableau ${p.boards.length}</button>` : ''}`
    }</div>
    <div id="panel-status">${statusHtml(repoOf())}</div>
  </section>`);
  bind(card, repoOf);
}

/** Apply a change on this device and redraw at once; the sealing ends later. */
function commit(card: HTMLElement, repo: () => string, next: Panel, redraw: 'all' | 'status' = 'all') {
  message = null;
  const wasFull = panelFull();
  const saved = setPanelDraft(next, shown);
  shown = next;
  if (redraw === 'all') mountPanelEditor(card, repo);
  else drawStatus(card, repo);
  void saved.then((ok) => {
    if (!card.isConnected) return;
    // #1190: another tab changed it too: redrawn, but never under a field being typed (its rows stay those of `shown`)
    if (panelJson(working()) !== panelJson(shown) && (redraw === 'all' || !card.contains(document.activeElement))) redrawAll(card, repo);
    else if (!ok || wasFull || panelFull()) drawStatus(card, repo);
  });
}

/** The rows as they are now; the focus stays on its control only if that still speaks of the same row. */
function redrawAll(card: HTMLElement, repo: () => string) {
  const id = card.contains(document.activeElement) ? document.activeElement!.id : '';
  const [b, r, i] = (id.match(/\d+/g) ?? []).map(Number);
  const item = () => JSON.stringify(i === undefined ? (shown.boards[b]?.rows[r] ?? shown.boards[b]) : shown.boards[b]?.rows[r]?.breakers[i]);
  const before = item();
  mountPanelEditor(card, repo);
  if (id) card.querySelector<HTMLElement>(item() === before ? `#${id}` : '#panel-title')?.focus({ preventScroll: true });
}

function drawStatus(card: HTMLElement, repo: () => string) {
  const zone = card.querySelector('#panel-status');
  if (!zone) return;
  zone.innerHTML = html(statusHtml(repo()));
  bindStatus(card, repo);
}

const at = (s: string) => s.split('-').map(Number);

/**
 * A button pressed here may be gone or greyed once the card is redrawn: the focus goes to the first
 * of `targets` that takes it (the pressed button first), and never stays on the page.
 */
function keepFocus(card: HTMLElement, targets: string[]) {
  for (const sel of [...targets, '#panel-add-board:not(:disabled)', '#panel-start', '#panel-title']) {
    const el = card.querySelector<HTMLElement>(sel);
    el?.focus({ preventScroll: true });
    if (el && el === document.activeElement) return;
  }
}

/** Where to go when the pressed button no longer takes the focus. */
function after(el: HTMLElement, p: Panel): string[] {
  const d = el.dataset;
  if (d.pnRemove) {
    const [b, r, i] = at(d.pnRemove);
    return [`#pn-${b}-${r}-${i - 1}-remove`, `#pn-${b}-${r}-add`, `#pn-${b}-${r}-summary`, `#pn-${b}-row`];
  }
  if (d.pnAdd) {
    const [b, r] = at(d.pnAdd);
    return [`#pn-${b}-${r}-${p.boards[b].rows[r].breakers.length - 1}-label`];
  }
  if (d.pnDrop) return [`#pn-${at(d.pnDrop)[0]}-row`];
  if (d.pnAddRow) return [`#pn-${d.pnAddRow}-${p.boards[Number(d.pnAddRow)].rows.length - 1}-summary`];
  if (el.id === 'panel-add-board') return [`#pn-${p.boards.length - 1}-name`];
  return [];
}

function bind(card: HTMLElement, repo: () => string) {
  const on = (sel: string, run: (el: HTMLElement, p: Panel) => void) =>
    card.querySelectorAll<HTMLElement>(sel).forEach((el) =>
      el.addEventListener('click', () => {
        const p = asShown();
        run(el, p);
        const next = after(el, p);
        commit(card, repo, p);
        keepFocus(card, [`#${el.id}:not(:disabled)`, ...next]);
      }),
    );
  on('#panel-start', (_, p) => {
    open.add('0-0');
    p.boards.push({ name: '', rows: [newRow()] });
  });
  on('#panel-add-board', (_, p) => p.boards.push({ name: '', rows: [newRow()] }));
  on('#panel-drop-board', (_, p) => p.boards.pop());
  on('[data-pn-add-row]', (el, p) => {
    const b = Number(el.dataset.pnAddRow);
    open.add(`${b}-${p.boards[b].rows.length}`);
    p.boards[b].rows.push(newRow());
  });
  on('[data-pn-add]', (el, p) => {
    const [b, r] = at(el.dataset.pnAdd!);
    p.boards[b].rows[r].breakers.push(newBreaker());
  });
  on('[data-pn-drop]', (el, p) => {
    const [b, r] = at(el.dataset.pnDrop!);
    p.boards[b].rows.splice(r, 1);
    open.clear();
  });
  on('[data-pn-remove]', (el, p) => {
    const [b, r, i] = at(el.dataset.pnRemove!);
    p.boards[b].rows[r].breakers.splice(i, 1);
  });
  card.querySelectorAll<HTMLDetailsElement>('[data-pn-row]').forEach((d) => d.addEventListener('toggle', () => (d.open ? open.add(d.dataset.pnRow!) : open.delete(d.dataset.pnRow!))));
  card.dataset.live = ''; // unsaved.ts
  card.querySelectorAll<HTMLInputElement>('[data-pn-board]').forEach((f) =>
    f.addEventListener('change', () => {
      const p = asShown();
      p.boards[Number(f.dataset.pnBoard)].name = f.value = cleanName(f.value);
      commit(card, repo, p, 'status');
    }),
  );
  card.querySelectorAll<HTMLSelectElement>('[data-pn-rcd]').forEach((f) =>
    f.addEventListener('change', () => {
      const p = asShown();
      const [b, r] = at(f.dataset.pnRcd!);
      p.boards[b].rows[r].rcd = RCD_TYPES.find((t) => t === f.value) ?? '';
      commit(card, repo, p);
    }),
  );
  card.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-pn-f]').forEach((f) =>
    f.addEventListener('change', () => {
      const p = asShown();
      const [b, r, i] = at(f.dataset.pnAt!);
      const c = p.boards[b]?.rows[r]?.breakers[i];
      if (!c) return;
      const k = f.dataset.pnF!;
      if (k === 'label') rename(c, (f.value = cleanName(f.value)));
      else if (k === 'amps') c.amps = Number(f.value);
      else if (k === 'use') c.use = f.value as Use;
      else if (k === 'room') c.room = f.value;
      else c.off = (f as HTMLInputElement).checked;
      commit(card, repo, p, k === 'label' ? 'status' : 'all');
    }),
  );
  bindStatus(card, repo);
}

function bindStatus(card: HTMLElement, repo: () => string) {
  const cov = card.querySelector<HTMLDetailsElement>('#panel-coverage');
  cov?.addEventListener('toggle', () => (cov.open ? open.add('coverage') : open.delete('coverage')));
  card.querySelector('#panel-reset')?.addEventListener('click', () => {
    open.clear();
    message = null;
    void setPanelDraft(null).then(() => {
      mountPanelEditor(card, repo);
      keepFocus(card, []);
    });
  });
  card.querySelector('#panel-save')?.addEventListener('click', () => {
    message = { ok: true, text: 'Envoi chiffré en cours…' };
    drawStatus(card, repo);
    panelToSend()
      .then((p) => putSecret(repo(), PANEL_SECRET, panelJson(p)))
      .then(() => (message = { ok: true, text: 'Enregistré pour le foyer, scellé en secret : partagé avec les autres appareils après la prochaine collecte.' }))
      .catch((err: Error) => (message = { ok: false, text: err.message }))
      .finally(() => drawStatus(card, repo));
  });
}
