// S-1.33 (#1194): « Emporter mes saisies », beside the encrypted backup (Outils → Exporter mes données,
// ⚙ Sécurité). Downloads the file, or reads one back: what differs is shown entry by entry and asked before
// anything is replaced. What goes and what stays, the file and the writing: carried.ts. Loaded on demand.
import { dataImported, ds, onLock } from '../app';
import { datedFileName } from '../backup';
import { CARRIED, type Carried, type Home, type OtherKey, type Row, LEFT, MAX_BYTES, TOO_BIG, compare, importRows, makeFile, openFile, openWithPhrase } from '../carried';
import { alertHtml, switchField } from '../components';
import { downloadBlob } from '../download';
import { onCard } from '../events';
import { andList, localDay, plural } from '../glossary';
import { painted } from '../painted';
import { bindReveal, hideSecrets, revealButton } from '../reveal';
import { noSaveAttrs } from '../settings';
import { html } from '../trusted';
import { esc, longDate } from '../ui';

/** The file being compared (decrypted: forgotten on lock) and the rows switched on. */
let pending: { file: Carried; rows: Row[]; same: number; onlyHere: string[]; on: Set<string> } | null = null;
let message: { kind: 'good' | 'info' | 'bad'; text: string } | null = null;
/** A file sealed with an earlier key: the passphrase of that day is asked (never kept: read once from its field). */
let other: OtherKey | null = null;
let busy = false;
/** The chosen rows are being written: too late to cancel. */
let writing = false;
onLock(() => {
  pending = null;
  other = null;
  message = null;
});

const home = (): Home => ({ source: ds!.source, key: ds!.key });
const names = (labels: string[]) => andList(labels.map((l) => `« ${l} »`));

function choices(rows: Row[], state: Row['state'], legend: string, hint = ''): string {
  const list = rows.filter((r) => r.state === state);
  if (!list.length) return '';
  return `<fieldset class="sim-choices"><legend>${legend}</legend>${hint}${list
    .map((r) => switchField(r.item.label, pending!.on.has(r.item.id), { 'data-carry': r.item.id }, { sub: `ici : ${r.here} · dans le fichier : ${r.there}`.replace(/(\d) /g, '$1\u00a0') }))
    .join('')}</fieldset>`;
}

function comparison(): string {
  const { file, rows, same, onlyHere } = pending!;
  const locked = rows.filter((r) => r.state === 'locked');
  return `<div id="carry-diff" class="carry-diff" data-live>
    <h3 id="carry-title" tabindex="-1">Fichier de saisies${file.made ? ` du ${esc(longDate(file.made))}` : ''}</h3>
    <p class="hint">Rien n’est encore changé sur cet appareil.${same ? ` ${plural(same, 'saisie est identique', 'saisies sont identiques')} ici et dans le fichier.` : ''}</p>
    ${choices(rows, 'differs', 'Différentes sur cet appareil', '<p class="hint">Activer une saisie remplace celle d’ici par celle du fichier.</p>')}
    ${choices(rows, 'new', 'Absentes de cet appareil')}
    ${locked.length ? alertHtml('warn', esc(`${names(locked.map((r) => r.item.label))} : gardé ici avec une autre phrase de passe, donc jamais remplacé.`)) : ''}
    ${onlyHere.length ? `<p class="hint muted">Seulement sur cet appareil, gardé tel quel : ${esc(andList(onlyHere))}.</p>` : ''}
    <div class="controls">
      <button type="button" class="btn primary" id="carry-import">Reprendre les saisies activées</button>
      <button type="button" class="btn secondary" id="carry-cancel">Annuler</button>
    </div></div>`;
}

function phraseForm(): string {
  return `<form id="carry-phrase" class="carry-diff">
    <h3>Fichier fait avec une autre clé</h3>
    <p class="hint" id="carry-phrase-hint">La clé des données a changé depuis. Tapez la phrase de passe en cours le jour où ce fichier a été fait (celle d’aujourd’hui, si seule la clé a été refaite). Elle ne sert qu’à l’ouvrir ici, et n’est pas gardée.</p>
    <label for="carry-pass">Phrase de passe de ce jour-là</label>
    <div class="secret-field"><input id="carry-pass" ${noSaveAttrs(true)} required aria-describedby="carry-phrase-hint">${revealButton('carry-pass')}</div>
    <div class="controls">
      <button type="submit" class="btn primary" id="carry-unlock">Ouvrir le fichier</button>
      <button type="button" class="btn secondary" id="carry-cancel">Annuler</button>
    </div>
    <p class="hint" id="carry-wait" role="status"></p></form>`;
}

export function drawCarry(el: HTMLElement) {
  const demo = ds!.source === 'demo';
  const open = !!el.querySelector<HTMLDetailsElement>('#carry-what')?.open;
  el.innerHTML = html(`<div class="card-head"><h2>Emporter mes saisies</h2></div>
    <p class="hint">Factures, travaux, gestes, budget… ne sont gardés que dans ce navigateur. Ce fichier les porte sur un autre appareil, ou à une nouvelle adresse du site. Il est chiffré : rien n’y est lisible sans la phrase de passe.</p>
    ${demo ? '<p class="hint muted">Dans la démo, il ne contient que des saisies fictives et ne se reprend que dans la démo.</p>' : ''}
    <div class="actions">
      <button type="button" class="btn secondary" id="carry-save">Télécharger mes saisies</button>
      <button type="button" class="btn secondary" id="carry-open">Reprendre un fichier de saisies…</button>
      <input type="file" id="carry-file" accept=".json,application/json" hidden>
    </div>
    <div id="carry-msg" tabindex="-1">${message ? alertHtml(message.kind, esc(message.text), { role: 'note' }) : ''}</div>
    ${other ? phraseForm() : pending ? comparison() : ''}
    <details class="table-details" id="carry-what"${open ? ' open' : ''}><summary>Ce que contient le fichier</summary>
      <p class="hint">Emporté, s’il y a une saisie : ${CARRIED.map((i) => esc(i.label.charAt(0).toLowerCase() + i.label.slice(1))).join(' ; ')}.</p>
      <p class="hint">Reste sur cet appareil :</p><ul class="hint">${LEFT.map((l) => `<li>${esc(l.label)}.</li>`).join('')}</ul>
      <p class="hint muted">L’historique (chauffage, compteur, météo) n’y est pas : il se lit sur chaque appareil avec la phrase de passe.</p></details>`);
  const form = el.querySelector<HTMLElement>('#carry-phrase');
  if (form) bindReveal(form);
}

/** Draw again, then put the focus where the answer is: it is read aloud, and the keyboard goes on from there. */
function redraw(focus: string) {
  const el = document.getElementById('carry-card');
  if (!el || !ds) return;
  drawCarry(el);
  document.getElementById(focus)?.focus();
}
function say(kind: 'good' | 'info' | 'bad', text: string) {
  message = { kind, text };
  redraw('carry-msg');
}

/** The action under way: « Annuler » moves on, so what it was doing is dropped and another file can be picked at once. */
let turn = 0;
/** One action at a time; dropped when the app is locked, another home opened, or it is cancelled, before its end. */
async function run(what: string, fn: (h: Home, here: () => boolean) => Promise<void>) {
  if (busy) return;
  busy = true;
  const d = ds;
  const mine = ++turn;
  const here = () => ds === d && mine === turn;
  try {
    await fn(home(), here);
  } catch (err) {
    if (here()) say('bad', `${what} : ${err instanceof Error ? err.message : err}`);
  } finally {
    if (mine === turn) busy = false;
  }
}

const save = () =>
  run('Fichier impossible', async (h, here) => {
    const { text, taken, locked, shared, unkept } = await makeFile(h, localDay());
    if (!here()) return;
    const left = `${locked.length ? ` Pas emporté, car gardé ici avec une autre phrase de passe : ${names(locked)}.` : ''}${unkept.length ? ` Pas emporté, car pas enregistré sur cet appareil : le dernier changement de ${names(unkept)} (l’écran où il est saisi dit pourquoi).` : ''}`;
    if (!taken.length) return say('info', `Rien à emporter : ${shared.length ? 'ce que cet appareil garde est déjà enregistré pour le foyer' : 'aucune saisie lisible sur cet appareil'}.${left}`);
    downloadBlob(new Blob([text], { type: 'application/json' }), datedFileName('saisies'));
    say(left ? 'info' : 'good', `Fichier téléchargé, avec ${plural(taken.length, 'saisie')} : ${andList(taken)}.${left}`);
  });

const REFUSED = 'Rien n’a été changé sur cet appareil.';
const read = (f: File) =>
  run('Fichier illisible', async (h, here) => {
    pending = null;
    other = null;
    const file = f.size > MAX_BYTES ? { error: TOO_BIG } : await openFile(await f.text(), h);
    if (!here()) return;
    if ('error' in file) return say('bad', `${file.error} ${REFUSED}`);
    if ('derivation' in file) {
      other = file;
      message = null;
      return redraw('carry-pass');
    }
    await show(file, h, here);
  });

const unlock = (form: HTMLFormElement) =>
  run('Ouverture impossible', async (h, here) => {
    hideSecrets(form);
    const field = form.querySelector<HTMLInputElement>('#carry-pass')!;
    const phrase = field.value;
    field.value = '';
    const asked = other!;
    form.setAttribute('aria-busy', 'true');
    const button = form.querySelector<HTMLButtonElement>('#carry-unlock')!;
    button.textContent = 'Ouverture…';
    button.setAttribute('aria-disabled', 'true'); // not `disabled`: the focus stays; a second press does nothing (run)
    form.querySelector('#carry-wait')!.textContent = 'Ouverture du fichier : l’écran peut rester figé quelques secondes.';
    await painted(); // #1190: the derivation may hold the page for seconds: said before
    if (!here() || other !== asked) return;
    let file: Awaited<ReturnType<typeof openWithPhrase>>;
    try {
      file = await openWithPhrase(asked, phrase, h);
    } catch (err) {
      if (other !== asked) return;
      throw err;
    }
    if (!here() || other !== asked) return; // locked, or cancelled meanwhile
    if (!file) {
      message = { kind: 'bad', text: `Cette phrase n’ouvre pas le fichier : vérifiez-la, ou le fichier est abîmé. ${REFUSED}` };
      return redraw('carry-pass');
    }
    other = null;
    if ('error' in file) return say('bad', `${file.error} ${REFUSED}`);
    await show(file, h, here);
  });

/** Compare `file` with the device as it is now, and ask; `before`: what to say first (an import that is not finished). */
async function show(file: Carried, h: Home, here: () => boolean, before = '') {
  const c = await compare(file, h);
  if (!here()) return;
  const unread = [
    ...(file.skipped ? [plural(file.skipped, 'saisie de ce fichier n’est pas lisible', 'saisies de ce fichier ne sont pas lisibles')] : []),
    ...(file.partial.size ? [`lu en partie seulement : ${andList([...file.partial].map(([id, n]) => `« ${CARRIED.find((i) => i.id === id)!.label} »${n ? ` (${n})` : ''}`))}`] : []),
  ].join(' ; ');
  const skipped = unread ? `${unread.charAt(0).toUpperCase()}${unread.slice(1)}. Gardez le fichier, mettez l’appli à jour, puis recommencez.` : '';
  if (!c.rows.length) return say(skipped ? 'info' : 'good', `${before}${c.same ? `Rien à reprendre : ${plural(c.same, 'saisie identique', 'saisies identiques')} ici et dans le fichier.` : 'Rien à reprendre : aucune saisie dans ce fichier.'} ${skipped}`.trim());
  pending = { file, ...c, on: new Set(c.rows.filter((r) => r.state === 'new').map((r) => r.item.id)) };
  message = before || skipped ? { kind: before ? 'bad' : 'info', text: `${before}${skipped}`.trim() } : null;
  redraw(before ? 'carry-msg' : 'carry-title');
}

const accept = () =>
  run('Reprise interrompue', async (h, here) => {
    const { file, rows, on } = pending!;
    const chosen = rows.filter((r) => on.has(r.item.id));
    if (!chosen.length) return say('info', 'Aucune saisie n’est activée : activez celles à reprendre, ou annulez.');
    writing = true;
    for (const id of ['carry-import', 'carry-cancel']) document.getElementById(id)?.setAttribute('aria-disabled', 'true');
    const { done, failed, moved } = await importRows(chosen, h, here).finally(() => (writing = false));
    if (!here()) return;
    const good = done.length ? `${plural(done.length, 'saisie reprise', 'saisies reprises')} : ${andList(done)}. ` : '';
    const bad = `${failed.length ? `Non enregistré sur cet appareil : ${names(failed)}. Le navigateur a refusé l’écriture (stockage plein, navigation privée ?) : gardez le fichier et recommencez. ` : ''}${
      moved.length ? `Changé entre-temps dans un autre onglet, donc pas remplacé : ${names(moved)}. Voici ce qui diffère maintenant. ` : ''
    }`;
    pending = null;
    if (bad) await show(file, h, here, `${good}${bad}`);
    else message = { kind: 'good', text: good.trim() };
    if (!here()) return;
    dataImported(chosen.filter((r) => done.includes(r.item.label)).flatMap((r) => r.item.places.map((p) => p.name))); // the page is drawn again, this card with it
    document.getElementById('carry-msg')?.focus();
  });

onCard({
  click(el) {
    if (el.id === 'carry-save') void save();
    else if (el.id === 'carry-open') document.getElementById('carry-file')?.click();
    else if (el.id === 'carry-import') void accept();
    else if (el.id === 'carry-cancel') {
      if (writing) return true; // the end of the writing says what was changed
      turn++;
      busy = false;
      pending = null;
      other = null;
      say('info', `Reprise annulée. ${REFUSED}`);
    } else return false;
    return true;
  },
  submit(form, e) {
    if (form.id !== 'carry-phrase') return false;
    e.preventDefault();
    if (other) void unlock(form);
    return true;
  },
  change(t) {
    if (t.id === 'carry-pass') return true; // read at the submit only
    if (t.id === 'carry-file') {
      const f = (t as HTMLInputElement).files?.[0];
      if (f) void read(f);
      t.value = ''; // the same file can be picked again
      return true;
    }
    if (t.dataset.carry === undefined || !pending) return false;
    if ((t as HTMLInputElement).checked) pending.on.add(t.dataset.carry);
    else pending.on.delete(t.dataset.carry);
    return true;
  },
});
