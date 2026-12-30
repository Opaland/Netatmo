// « Mes gestes » (Outils, #808, D145), loaded on demand: the household's dated actions and what
// each one changed, measured (mes-gestes.ts). The actions stay on this device, encrypted with the
// data key (local-store.ts); the free text is never sent anywhere.
import { type DayRecord, addDays } from '../aggregate';
import { offPeakShares } from '../analysis';
import { datasetDoc, ds, onDatasetLoaded } from '../app';
import { alert, list } from '../components';
import { onCard } from '../events';
import { silenceTodo } from './todo';
import { dayShort, fmt1, localDay } from '../glossary';
import { loadNote, noteKept, updateNote } from '../local-store';
import {
  ACT_KINDS,
  ACT_MAX_DAYS,
  ACT_MEASURE,
  ACT_MIN_DAYS,
  type Act,
  type ActKind,
  MAX_ACTS,
  MAX_ACT_NOTE,
  type Measure,
  type Measured,
  NOISE_MIN_SAMPLES,
  type Outcome,
  type Series,
  actName,
  dailySeries,
  actFit,
  signatureChange,
  signatureWeight,
  heatingSeries,
  homeAct,
  measureAct,
  newActId,
  parseActs,
  pendingKind,
  perDayChange,
  sortActs,
  upsertAct,
  waterPerDay,
} from '../mes-gestes';
import { unmeasuredPhrase } from '../room-offline';
import { html } from '../trusted';
import { activeRooms, costAvailable, dayPrices, esc, firstDay, fmtEur, fmtKwh, lastDay, longDate, nf0, offCol, pct } from '../ui';
import { HEATING_DAY_BELOW } from '../works';
import { roomNameShown, stoppedIds } from './offline-rooms';
import { judgedOut } from './quality';
import { heatingPrice } from './setpoint';

const NOTE = 'acts';

/**
 * The demo's own actions (made up, like its data), so that the page shows a result: both already
 * seen, the demo's Accueil announces nothing.
 */
export const DEMO_ACTS: Act[] = [
  { id: 'g2', day: '2026-10-19', kind: 'chauffe-eau', note: 'chauffe la nuit seulement', seen: true },
  { id: 'g1', day: '2025-01-06', kind: 'consigne', note: 'chambres à 17 °C', seen: true },
];

const none = (source: string): Act[] => (source === 'demo' ? DEMO_ACTS : []);
const stored = datasetDoc((d) => loadNote<Act[]>(NOTE, d.source, d.key, parseActs, none(d.source)));
/** The actions as last changed here (`stored` was read before). */
let memory: Act[] | null = null;
let editing: string | null = null;
let removed: Act | null = null;
let acts: Act[] = [];
let formKind: ActKind | null = null;
let sources: { of: object; value: Sources } | null = null;
// never another dataset's actions, nor anything kept behind a lock (#247)
onDatasetLoaded(() => {
  memory = null;
  editing = null;
  removed = null;
  sources = null;
  acts = [];
  formKind = null;
});

/** The actions of this dataset, once read. */
function load(): Promise<Act[]> {
  const d = ds;
  return new Promise((resolve) => {
    const now = stored.get(d, () => resolve(memory ?? stored.get(d) ?? []));
    if (now !== undefined || stored.status(d) !== 'loading') resolve(memory ?? now ?? []);
  });
}

/** What another tab noted since is kept: `acts` is the list as it is after. */
async function save(change: (now: Act[]) => Act[]): Promise<void> {
  const d = ds!;
  const { value } = await updateNote(NOTE, d.source, d.key, parseActs, none(d.source), change);
  if (ds === d) acts = memory = value;
}

// ------------------------------------------------------------------ the measure, on the data shown

interface Sources {
  /** The radiators' records of the rooms shown, and the days not judged. */
  heating: DayRecord[];
  exclude: Set<string>;
  /** The heating series of an action's day (its own signature), null without a signature. */
  byDay: Map<string, Series | null>;
  /** The water heater's records, and its series of an action's day: euros at the prices of that
      day (`eur`) or, without prices, kWh. */
  waterRecords: DayRecord[];
  water: Map<string, { series: Series; eur: boolean }>;
}
/** The whole home, whatever the Accueil's selection: an action is not a filter. */
function sourcesNow(): Sources {
  const d = ds!;
  if (sources?.of === d.records) return sources.value;
  const shown = new Set(activeRooms().map((r) => r.id));
  const records = d.records.filter((r) => shown.has(r.room));
  const exclude = judgedOut(d.records, '0000-01-01', lastDay());
  const value: Sources = { heating: records.filter((r) => r.cat === 'heating'), exclude, byDay: new Map(), waterRecords: records.filter((r) => r.cat === 'water_heater'), water: new Map() };
  sources = { of: d.records, value };
  return value;
}

/** The water heater around an action, at the prices of its day. */
function waterOf(day: string): { series: Series; eur: boolean } {
  const s = sourcesNow();
  const hit = s.water.get(day);
  if (hit) return hit;
  const price = costAvailable() ? dayPrices()(day) : null;
  const off = offCol();
  const out = { series: dailySeries(waterPerDay(s.waterRecords, ds!.tariffs, price, off, offPeakShares(ds!.tariffs, off)), s.exclude), eur: price !== null };
  s.water.set(day, out);
  return out;
}

type Shown = Outcome | { state: 'non-mesure' } | { state: 'sans-meteo' } | { state: 'sans-signature' };

function outcomeOf(a: Act): Shown {
  const m = ACT_MEASURE[a.kind];
  if (!m) return { state: 'non-mesure' };
  const s = sourcesNow();
  if (m === 'chauffage') {
    if (!ds!.weather) return { state: 'sans-meteo' };
    if (!s.byDay.has(a.day)) {
      // the signature of the days before this action, and the days weighed by it
      const fit = actFit(s.heating, ds!.weather, s.exclude, a.day);
      s.byDay.set(a.day, fit ? heatingSeries(s.heating, ds!.weather, s.exclude, stoppedIds(), signatureWeight(fit)) : null);
    }
    const series = s.byDay.get(a.day);
    return series ? measureAct(a.day, firstDay(), lastDay(), series, signatureChange) : { state: 'sans-signature' };
  }
  return measureAct(a.day, firstDay(), lastDay(), waterOf(a.day).series, perDayChange);
}

// ------------------------------------------------------------------ the words

const NOT_MEASURED: Record<'offre' | 'puissance' | 'radiateur', string> = {
  offre: 'Pas de mesure avant / après : un changement d’offre change le prix du kWh, pas la consommation. Il se lit sur la facture ; <a class="link" href="#outils-offres">la comparaison des offres</a> le chiffre sur votre consommation.',
  puissance: 'Pas de mesure avant / après : la puissance souscrite change l’abonnement, pas la consommation. <a class="link" href="#usages">La puissance maximale atteinte</a> dit si elle suffit.',
  radiateur: 'Pas de mesure avant / après : avant ce jour, ce radiateur n’était pas relevé, l’appli n’a rien à quoi le comparer. Sa consommation se suit <a class="link" href="#pieces">sur la page de sa pièce</a>.',
};
const WHAT: Record<Measure, string> = { chauffage: 'de chauffage à climat égal', eau: 'd’eau chaude par jour' };
const days = (n: number) => `${nf0.format(n)}\u00a0jour${n > 1 ? 's' : ''}`;

/** « ≈ 9 € de moins (≈ 45 kWh) », what the change weighs over the days counted after. */
function weight(a: Act, m: Measured, measure: Measure): string {
  const less = m.delta < 0 ? 'de moins' : 'de plus';
  const abs = Math.abs(m.delta);
  if (measure === 'eau') return waterOf(a.day).eur ? `≈\u00a0${fmtEur(abs)} ${less}` : `≈\u00a0${fmtKwh(abs)} ${less}`;
  const price = heatingPrice();
  return price !== null ? `≈\u00a0${fmtEur(abs * price)} ${less} au prix actuel (≈\u00a0${fmtKwh(abs)})` : `≈\u00a0${fmtKwh(abs)} ${less}`;
}

/** The sentences under a measured change: the spans, what was left out, when it is refined. */
function detail(a: Act, m: Measured, measure: Measure): string {
  const out = [`Les ${days(m.n)} après (du ${dayShort(m.after.from)} au ${dayShort(m.after.to, true)}) contre les ${days(m.n)} avant${measure === 'chauffage' ? ', chacun rapporté à ce que le logement consomme d’habitude par la même température dehors' : ''}.`];
  const gone = [m.after.missing ? `${days(m.after.missing)} après` : '', m.before.missing ? `${days(m.before.missing)} avant` : ''].filter(Boolean);
  if (gone.length) out.push(`Écartés (${measure === 'chauffage' ? `sans relevé, sans température dehors, ${HEATING_DAY_BELOW} °C ou plus dehors` : 'sans relevé'}, estimés ou touchés par une coupure) : ${gone.join(' et ')}.`);
  if (m.leftOut.size) out.push(`Comparé ${unmeasuredPhrase(m.leftOut, roomNameShown())}.`);
  if (m.n < ACT_MAX_DAYS && m.after.to >= lastDay()) out.push(`Nouveau calcul le ${longDate(addDays(a.day, m.n + 7))}, sur ${days(m.n + 7)}.`);
  return out.map((s) => `<p class="hint muted">${esc(s)}</p>`).join('');
}

function resultHtml(a: Act, o: Shown): string {
  const measure = ACT_MEASURE[a.kind];
  if (o.state === 'non-mesure' || !measure) return `<p class="hint">${NOT_MEASURED[a.kind as 'offre']}</p>`;
  if (o.state === 'sans-meteo') return '<p class="hint">Pas de mesure : la température extérieure n’est pas relevée (prochaine collecte).</p>';
  if (o.state === 'sans-signature') return '<p class="hint">Pas de mesure : l’appli ne connaît pas encore assez le logement avant ce geste (il lui faut une trentaine de jours de chauffe pour savoir ce qu’il consomme selon la température dehors).</p>';
  if (o.state === 'attente') {
    const first = o.on === addDays(a.day, ACT_MIN_DAYS);
    return `<p class="act-result"><b>Résultat le ${esc(longDate(o.on))}</b></p><p class="hint muted">${
      first ? `Il faut ${ACT_MIN_DAYS} jours relevés après le geste pour le comparer aux ${ACT_MIN_DAYS} jours d’avant.` : `Pas encore lisible : trop de jours sans relevé${measure === 'chauffage' ? ' ou trop doux pour le chauffage' : ''}, d’un côté ou de l’autre. Le calcul reprend avec une semaine de plus.`
    }</p>`;
  }
  if (o.state === 'impossible') {
    const why =
      o.why === 'avant-trop-court'
        ? `moins de ${ACT_MIN_DAYS} jours de données avant ce geste`
        : o.why === 'jours-manquants'
          ? measure === 'chauffage'
            ? `trop peu de jours de chauffe relevés (moins de ${HEATING_DAY_BELOW} °C dehors), avant ou après ce geste, dans les ${ACT_MAX_DAYS} jours qui l’entourent`
            : `trop peu de jours relevés, avant ou après ce geste, dans les ${ACT_MAX_DAYS} jours qui l’entourent`
          : measure === 'chauffage'
            ? 'pas de chauffage relevé avant ce geste'
            : 'pas d’eau chaude relevée avant ce geste';
    return `<p class="hint">Pas de mesure : ${esc(why)}.</p>`;
  }
  const figure = `${pct(o.pct)} ${WHAT[measure]}`;
  if (o.clear)
    return `<p class="act-result"><b class="num">${esc(pct(o.pct))}</b> ${WHAT[measure]}</p>
      <p>Soit ${esc(weight(a, o, measure))} sur ces ${days(o.n)}.</p>
      <p class="hint muted">Sur l’année d’avant, deux périodes voisines sans geste ne se sont jamais écartées de plus de ±${fmt1(o.noise!)}\u00a0% (${o.samples} comparaisons) : cet écart en sort.</p>${detail(a, o, measure)}`;
  return `<p class="act-result"><b>Pas d’effet mesurable pour l’instant</b></p>
    <p class="hint">${
      o.noise === null
        ? `Écart relevé : ${esc(figure)}, mais l’historique est trop court pour dire s’il sort de l’ordinaire (${o.samples} comparaison${o.samples > 1 ? 's' : ''} passée${o.samples > 1 ? 's' : ''}, il en faut ${NOISE_MIN_SAMPLES}).`
        : `Écart relevé : ${esc(figure)}. Sur l’année d’avant, deux périodes voisines sans geste se sont déjà écartées jusqu’à ±${fmt1(o.noise)}\u00a0% (${o.samples} comparaisons) : cet écart n’en sort pas, l’appli n’en fait pas un gain.`
    }</p>${detail(a, o, measure)}`;
}

/** The few words of a result, for the line of the Accueil. */
function shortResult(a: Act, o: Outcome): string {
  if (o.state === 'attente') return `résultat le ${dayShort(o.on)}`;
  if (o.state !== 'mesure') return '';
  return o.clear ? `${pct(o.pct)} ${WHAT[ACT_MEASURE[a.kind]!]}` : 'pas d’effet mesurable';
}

// ------------------------------------------------------------------ the page

const actHtml = (a: Act) => `<li class="card act" id="act-${a.id}">
    <h2>${esc(actName(a))} <small class="muted">${esc(longDate(a.day))}</small></h2>
    ${resultHtml(a, outcomeOf(a))}
    <p class="act-actions"><button type="button" class="link" data-act-edit="${a.id}">Modifier<span class="sr-only"> ${esc(actName(a))} du ${esc(longDate(a.day))}</span></button>
    <button type="button" class="link" data-act-del="${a.id}">Retirer<span class="sr-only"> ${esc(actName(a))} du ${esc(longDate(a.day))}</span></button></p>
  </li>`;

function listHtml(acts: Act[]): string {
  return `${
    removed
      ? `<p class="hint" id="acts-undo">« ${esc(actName(removed))} » du ${esc(longDate(removed.day))} : retiré. <button type="button" class="link" id="acts-undo-btn">Annuler</button></p>`
      : ''
  }${
    acts.length
      ? `<ol class="gestes acts" aria-label="Mes gestes, le plus récent d’abord">${acts.map(actHtml).join('')}</ol>`
      : alert('info', 'Aucun geste noté', 'Notez la date d’un changement (une consigne baissée, un chauffe-eau reprogrammé…) : sept jours plus tard, l’appli dit ce qu’il a changé.')
  }${noteKept(NOTE, ds!.source) ? '' : '<p class="hint muted">Ces gestes dureront jusqu’au verrouillage : reconnectez-vous avec la phrase de passe pour qu’ils soient enregistrés (chiffrés) sur cet appareil.</p>'}`;
}

function formHtml(kind: ActKind | null): string {
  const today = localDay();
  return `<section class="card" id="acts-form">
    <div class="card-head"><h2 id="acts-form-title">Noter un geste</h2></div>
    <div class="absence-add">
      <label class="money-field">Date du geste <input type="date" id="act-day" min="${firstDay()}" max="${today}" value="${today}" required></label>
      <label class="money-field">Geste <select id="act-kind">${Object.entries(ACT_KINDS)
        .map(([k, l]) => `<option value="${k}"${k === kind ? ' selected' : ''}>${esc(l)}</option>`)
        .join('')}</select></label>
      <label class="money-field">Précision <small>(facultatif)</small> <input type="text" id="act-note" maxlength="${MAX_ACT_NOTE}" autocomplete="off"></label>
    </div>
    <p class="hint">Une consigne baissée (ou « autre ») se mesure sur le chauffage, un chauffe-eau reprogrammé sur l’eau chaude ; une offre, une puissance ou un radiateur rebranché se notent sans mesure.</p>
    <p class="act-actions"><button type="button" class="primary small" id="act-save">Noter ce geste</button>
    <button type="button" class="link" id="act-cancel" hidden>Annuler</button></p>
    <p class="hint" id="acts-msg" role="status"></p>
  </section>`;
}

const HOW = `<details class="table-details"><summary>Comment c’est calculé</summary>
    <p class="hint">À partir de ${ACT_MIN_DAYS} jours relevés après le geste, l’appli compare ces jours aux mêmes jours en nombre juste avant ; la fenêtre grandit par semaines entières jusqu’à ${ACT_MAX_DAYS} jours, puis s’arrête (au-delà, autre chose a changé aussi). Pour le chauffage, la comparaison est à climat égal : les kWh des radiateurs de chaque jour sont rapportés à ce que le logement consomme d’habitude par la même température dehors (sa signature, celle de la prévision de l’Accueil, calculée sur les jours d’avant le geste) ; seuls comptent les jours de chauffe (moins de ${HEATING_DAY_BELOW} °C dehors), et il en faut au moins la moitié de chaque côté. Le bois du poêle n’est pas compté. Pour le chauffe-eau, c’est son coût par jour, avant comme après, aux prix du contrat le jour du geste (une hausse de tarif n’est pas un effet du geste) ; ses kWh sans prix connu.</p>
    <p class="hint">Un jour sans relevé d’une pièce, sans température dehors, estimé ou touché par une coupure est écarté, et compté dans la ligne « Écartés ». Une pièce relevée d’un seul côté est retirée des deux.</p>
    <p class="hint">Le bruit : la même comparaison est refaite, semaine après semaine, sur l’année qui précède le geste, là où rien n’a été noté. Si l’écart du geste ne dépasse pas le plus grand écart trouvé ainsi, l’appli écrit « pas d’effet mesurable », jamais un gain : un petit effet réel peut donc rester sous ce seuil, surtout si l’année d’avant a connu une absence ou une panne. À l’inverse, un effet peut être annoncé par hasard : moins d’une fois sur dix, sur 400 logements fictifs où rien n’avait changé. Un autre changement le même mois (absence, invités, début de saison de chauffe) peut aussi tromper la mesure : elle dit ce qui a changé après le geste, pas pourquoi.</p>
    <p class="hint muted">Les gestes restent sur cet appareil, chiffrés avec votre phrase de passe : ils ne sont envoyés ni à GitHub, ni à l’IA, et un autre appareil ne les voit pas : seul le fichier « Emporter mes saisies » (Outils → Exporter mes données) les y porte.</p>
  </details>`;

function drawList(focus?: string) {
  const el = document.getElementById('acts-list');
  if (!el) return;
  el.innerHTML = html(listHtml(acts));
  if (focus) document.querySelector<HTMLElement>(focus)?.focus();
  void markSeen();
}

/** A result shown is a result seen: the Accueil stops announcing it. */
async function markSeen() {
  const fresh = acts.filter((a) => !a.seen && outcomeOf(a).state === 'mesure');
  if (!fresh.length) return;
  const ids = new Set(fresh.map((a) => a.id));
  await save((now) => now.map((a) => (ids.has(a.id) ? { ...a, seen: true } : a)));
}

export async function mountActs(zone: HTMLElement | null) {
  if (!zone?.isConnected) return;
  const d = ds;
  const read = await load();
  if (ds !== d || !zone.isConnected) return; // #247: locked or another dataset since
  acts = read;
  // « C'est fait » on a gain: kept until an action is noted (the page can be drawn twice on arrival)
  formKind = pendingKind.take() ?? formKind;
  sources = null; // the prices may have changed since the last visit
  editing = null;
  removed = null;
  zone.removeAttribute('aria-busy');
  zone.innerHTML = html(`<p class="hint">Notez ce que vous changez chez vous, avec sa date. Sept jours plus tard, l’appli compare l’après à l’avant, à climat égal pour le chauffage, et dit si le geste a changé quelque chose — ou si l’écart est trop petit pour le dire. Pas d’idée de geste ? <a class="link" href="#outils-economies">Où sont les économies ?</a></p>
  ${formHtml(formKind)}
  <div id="acts-list"></div>
  ${HOW}`);
  drawList();
}

/** The form back to « Noter un geste ». */
function resetForm() {
  editing = null;
  const set = (id: string, v: string) => ((document.getElementById(id) as HTMLInputElement | null)!.value = v);
  set('act-day', localDay());
  set('act-note', '');
  document.getElementById('acts-form-title')!.textContent = 'Noter un geste';
  document.getElementById('act-save')!.textContent = 'Noter ce geste';
  document.getElementById('act-cancel')!.hidden = true;
}

const say = (text: string) => {
  const msg = document.getElementById('acts-msg');
  if (msg) msg.textContent = text;
};

onCard({
  click(el) {
    if (!document.getElementById('acts-form')) return false;
    if (el.id === 'act-save') {
      const day = (document.getElementById('act-day') as HTMLInputElement).value;
      const kind = (document.getElementById('act-kind') as HTMLSelectElement).value;
      const note = (document.getElementById('act-note') as HTMLInputElement).value;
      const before = acts.find((a) => a.id === editing);
      const [clean] = parseActs([{ id: before?.id ?? newActId(acts), day, kind, note, seen: !!before && before.seen && before.day === day && before.kind === kind }]);
      if (!clean || day > localDay()) return (say('Indiquez la date du geste, aujourd’hui au plus tard.'), true);
      const full = `La liste est pleine (${MAX_ACTS} gestes) : retirez-en un pour en noter un autre.`;
      if (!upsertAct(acts, clean)) return (say(full), true);
      removed = null;
      const edited = !!before;
      let id = clean.id;
      let noted = true;
      void save((now) => {
        if (!before) id = newActId(now); // the other tab may have taken this one
        const next = upsertAct(now, { ...clean, id });
        noted = next !== null; // the other tab may have filled the list (#1190)
        return next ?? now;
      }).then(() => {
        if (!noted) {
          drawList(); // what was typed stays in the form
          return say(`Geste non ${edited ? 'modifié' : 'noté'}. ${full}`);
        }
        formKind = null;
        resetForm();
        drawList(`[data-act-edit="${id}"]`);
        say(edited ? 'Geste modifié.' : 'Geste noté.');
      });
      return true;
    }
    if (el.id === 'act-cancel') {
      const id = editing;
      resetForm();
      say('');
      document.querySelector<HTMLElement>(`[data-act-edit="${id}"]`)?.focus();
      return true;
    }
    if (el.dataset.actEdit !== undefined) {
      const a = acts.find((x) => x.id === el.dataset.actEdit);
      if (!a) return true;
      editing = a.id;
      (document.getElementById('act-day') as HTMLInputElement).value = a.day;
      (document.getElementById('act-kind') as HTMLSelectElement).value = a.kind;
      (document.getElementById('act-note') as HTMLInputElement).value = a.note;
      document.getElementById('acts-form-title')!.textContent = 'Modifier le geste';
      document.getElementById('act-save')!.textContent = 'Enregistrer';
      document.getElementById('act-cancel')!.hidden = false;
      say('');
      document.getElementById('act-day')!.focus();
      return true;
    }
    if (el.dataset.actDel !== undefined) {
      const a = acts.find((x) => x.id === el.dataset.actDel);
      if (!a) return true;
      if (editing === a.id) resetForm();
      removed = a;
      // the button that had the focus is gone with its action: the focus goes to « Annuler »
      void save((now) => now.filter((x) => x.id !== a.id)).then(() => drawList('#acts-undo-btn'));
      return true;
    }
    if (el.id === 'acts-undo-btn' && removed) {
      const back = removed;
      removed = null;
      void save((now) => sortActs([...now.filter((x) => x.id !== back.id), back])).then(() => drawList(`[data-act-edit="${back.id}"]`));
      return true;
    }
    return false;
  },
});

// ------------------------------------------------------------------ the Accueil

/**
 * The line of the Accueil, one at most: a result not seen yet, else the next one awaited; nothing
 * otherwise (the zone stays empty, and the gain keeps its row in « À faire »).
 */
export async function fillActsHome(zone: HTMLElement | null) {
  if (!zone?.isConnected) return;
  const d = ds;
  const read = await load();
  if (ds !== d || !zone.isConnected) return;
  sources = null;
  const all = read.map((act) => {
    const o = outcomeOf(act);
    return { act, outcome: o.state === 'non-mesure' || o.state === 'sans-meteo' || o.state === 'sans-signature' ? null : o };
  });
  const x = homeAct(all);
  zone.innerHTML = html(x ? list([{ title: x.act.kind === 'autre' ? 'Mon geste' : ACT_KINDS[x.act.kind], sub: `du ${dayShort(x.act.day)} · ${shortResult(x.act, x.outcome!)}`, href: '#outils-gestes' }], 'Mes gestes') : '');
  // the Accueil holds in three screens (#311) with no room for one more row: while an action has a
  // result to show or to come, its line takes the place of the largest gain in « À faire » (D147,
  // D166), which stays one touch away, at the top of « Mes gestes »
  if (x) silenceTodo('gains');
}
