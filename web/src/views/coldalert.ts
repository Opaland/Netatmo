// S-12.5: prolonged cold in a living room (lazy module).
// - Confort: in-app alert for the rooms of the alert recorded by the collection (meta.cold_alert);
// - Paramètres: choose rooms and threshold, see each room's state and its pseudonym, and write
//   the repository secret COLD_ALERT_JSON, sealed in this browser (#497, like the household settings
//   of #459; the nightly collection opens a GitHub issue).
// Real names stay on this device: the public issue only shows « Pièce A, B… ».
import { ds, householdStatus, rawDataset, rerender } from '../app';
import { BEDROOMS_NAME, isBedroom } from '../household';
import {
  COLD_DAYS,
  COLD_MAX_ROOMS,
  COLD_THRESHOLDS,
  type ColdConfig,
  type Sensor,
  coldJson,
  coldPseudonym,
  collectedDay,
  coldSensors,
  coldStatus,
  householdCold,
  parseColdDraft,
} from '../cold';
import { sourceKey } from '../money';
import { hasToken } from '../settings';
import { bindMigrate, checkPlain, plainOffer, saveSecretText, secretWhere, tokenHint } from './household-secret';
import { esc, lastDay, longDate, table } from '../ui';
import { html } from '../trusted';
import '../simulators.css';
import { lsKey } from '../scope';
import { fmt1 as num1 } from '../glossary';
import { alertHtml, switchField } from '../components';
import { daysSpan, namesList, TODO_RANK } from '../todo';
import { addTodo } from './todo';

export const COLD_SECRET = 'COLD_ALERT_JSON';
const LS = lsKey('cold-draft');
/** #1170: the draft of the demo is its own, as the stopped rooms (#1118). */
const draftKey = () => sourceKey(LS, ds!.source);

const statusOf = (s: Sensor, c: ColdConfig) => coldStatus(s.means, c.threshold, c.days, lastDay(), collectedDay(ds!.meta));

/** #242: always the raw rooms and modules, whatever the household view shows. */
const sensors = (): Sensor[] => coldSensors(rawDataset() ?? ds!);

const shared = () => householdCold(ds!.meta);

function draft(): ColdConfig {
  try {
    const d = parseColdDraft(JSON.parse(localStorage.getItem(draftKey()) ?? 'null'));
    if (d) return d;
  } catch {
    /* default below */
  }
  return shared() ?? { threshold: 14, days: 1, rooms: [] };
}
function saveDraft(c: ColdConfig) {
  try {
    localStorage.setItem(draftKey(), JSON.stringify(c));
  } catch {
    /* kept for this visit */
  }
}

function describe(s: Sensor, c: ColdConfig): string {
  const r = statusOf(s, c);
  if (r.status === 'stale') return `<span class="muted">aucun relevé récent${r.lastDay ? ` (dernier le ${longDate(r.lastDay)})` : ''}</span>`;
  const last = `${num1(r.lastMean!)}\u00a0°C en moyenne le ${longDate(r.lastDay!)}`;
  return r.status === 'cold'
    ? `<strong class="ko-red">sous ${num1(c.threshold)}\u00a0°C depuis ${r.streak} jour${r.streak > 1 ? 's relevés' : ' relevé'}</strong> (${last})`
    : `${r.streak ? `sous le seuil depuis ${r.streak} jour${r.streak > 1 ? 's relevés' : ' relevé'}, ` : ''}${last}`;
}

// ------------------------------------------------------------------ Confort: the row of « À faire » (D140)
export function mountColdTodo() {
  if (!ds) return;
  const c = shared();
  if (!c) return;
  const byId = new Map(sensors().map((s) => [s.id, s]));
  const cold = c.rooms
    .map((id) => byId.get(id))
    .filter((s): s is Sensor => !!s && statusOf(s, c).status === 'cold');
  if (!cold.length) return;
  // direction D (D140): one row of « À faire » on the Accueil
  // one name once (the household view names every bedroom « Les chambres »)
  const names = [...new Set(cold.map((s) => (householdStatus().active && isBedroom(s.name) ? BEDROOMS_NAME : s.name)))];
  const streaks = cold.map((s) => statusOf(s, c).streak ?? 0);
  addTodo({
    key: 'cold',
    rank: TODO_RANK.cold,
    state: 'bad',
    title: `Froid prolongé\u00a0: ${namesList(names)}`,
    sub: `Sous ${num1(c.threshold)}\u00a0°C depuis ${daysSpan(streaks)} relevé${Math.max(...streaks) > 1 ? 's' : ''}.`,
    // each room, its days and its last mean are where the alert is set
    href: '#parametres-objectifs',
  });
}

// ------------------------------------------------------------------ Paramètres: configuration
let message: { ok: boolean; text: string } | null = null;

export function mountColdSettings(card: HTMLElement | null, repo: () => string, focus?: string) {
  if (!card || !ds || !card.isConnected) return;
  const list = sensors();
  if (!list.length) return card.remove();
  /** What the device holds, without the rooms that are gone. */
  const kept = (): ColdConfig => {
    const c = draft();
    return { ...c, rooms: c.rooms.filter((id) => list.some((s) => s.id === id)) };
  };
  const cfg = kept();
  const chosen = cfg.rooms;
  const active = shared();
  const demo = ds.source === 'demo';
  const canWrite = !demo && hasToken();
  card.hidden = false;
  card.innerHTML = html`<h2>Alerte froid prolongé <small class="muted">désactivée par défaut</small></h2>
    <p class="hint">Pour un proche âgé ou une résidence secondaire : quand une pièce choisie reste sous le seuil sur une journée entière (moyenne de 24 h), la collecte de la nuit ouvre une issue GitHub « Alerte froid prolongé » (GitHub vous l'envoie par e-mail), qui se ferme d'elle-même au retour au-dessus du seuil. L'issue est publique : <strong>ni température ni nom de pièce</strong>, seulement la date du premier jour froid et un pseudonyme (Pièce A, B…) dont la correspondance n'est visible qu'ici.</p>
    ${alertHtml('warn', "<strong>Ce n'est pas un dispositif de sécurité.</strong> Avec une collecte par nuit, l'alerte peut arriver jusqu'à 24 h après la journée froide, davantage si la collecte échoue ou si une sonde ne remonte plus. Pour une personne fragile, gardez un autre moyen de contact.")}
    <p class="hint">${
      active
        ? `<span class="tag tag-info">active</span> Enregistrée par la collecte : ${active.rooms.length} pièce${active.rooms.length > 1 ? 's' : ''}, seuil ${num1(active.threshold)}\u00a0°C pendant ${active.days} jour${active.days > 1 ? 's' : ''}.`
        : '<span class="muted">Aucune alerte enregistrée par la collecte.</span>'
    }</p>
    <div class="sim-form">
      <label>Seuil (moyenne du jour)<select id="cold-threshold">${COLD_THRESHOLDS.map((t) => `<option value="${t}" ${t === cfg.threshold ? 'selected' : ''}>${t}\u00a0°C</option>`).join('')}</select></label>
      <label>Pendant<select id="cold-days">${COLD_DAYS.map((d) => `<option value="${d}" ${d === cfg.days ? 'selected' : ''}>${d === 1 ? '1 jour (24 h)' : `${d} jours de suite`}</option>`).join('')}</select></label>
    </div>
    <fieldset class="sim-choices"><legend>Pièces suivies (${COLD_MAX_ROOMS} au plus)</legend>
      ${list
        .map(
          (s) => switchField(s.name, chosen.includes(s.id), { 'data-cold-room': s.id }, { sub: s.kind === 'station' ? 'station' : 'sonde du radiateur' }),
        )
        .join('')}
    </fieldset>
    ${
      chosen.length
        ? table(
            ['Dans l\'issue', 'Pièce', 'État'],
            chosen.map((id, i) => {
              const s = list.find((x) => x.id === id)!;
              return [coldPseudonym(i), esc(s.name), describe(s, cfg)];
            }),
            99,
          )
        : '<p class="hint muted">Activez au moins une pièce.</p>'
    }
    <p class="hint muted">${secretWhere(COLD_SECRET)}</p>
    <code class="sim-json">${esc(chosen.length ? coldJson(cfg) : '—')}</code>
    <div class="controls">
      <button type="button" class="primary small" id="cold-save" ${canWrite && chosen.length ? '' : 'disabled'}>Enregistrer l'alerte dans GitHub</button>
      <button type="button" class="link" id="cold-off" ${canWrite && active ? '' : 'disabled'}>Désactiver l'alerte</button>
    </div>
    <p class="hint muted">${
      demo ? 'Mode démonstration : rien n\'est enregistré.' : hasToken() ? 'Prise en compte à la prochaine collecte.' : tokenHint
    }</p>
    ${plainOffer(repo(), COLD_SECRET, canWrite)}
    ${message ? alertHtml(message.ok ? 'info' : 'bad', esc(message.text), { role: 'status' }) : ''}`;
  if (focus) card.querySelector<HTMLElement>(focus)?.focus();
  const remount = () => (card.isConnected ? mountColdSettings(card, repo) : rerender());
  if (canWrite) checkPlain(repo(), COLD_SECRET, remount);
  bindMigrate(card, repo(), COLD_SECRET, (m) => (message = m), remount);
  const update = (patch: Partial<ColdConfig>, from: string) => {
    saveDraft({ ...kept(), ...patch }); // #1190: over what the device holds now, another tab may have changed it
    message = null;
    mountColdSettings(card, repo, from); // keyboard users keep their place
  };
  card.querySelector<HTMLSelectElement>('#cold-threshold')!.addEventListener('change', (e) => update({ threshold: Number((e.target as HTMLSelectElement).value) }, '#cold-threshold'));
  card.querySelector<HTMLSelectElement>('#cold-days')!.addEventListener('change', (e) => update({ days: Number((e.target as HTMLSelectElement).value) }, '#cold-days'));
  for (const box of card.querySelectorAll<HTMLInputElement>('[data-cold-room]')) {
    box.addEventListener('change', () => {
      const id = box.dataset.coldRoom!;
      const others = kept().rooms.filter((r) => r !== id);
      const next = box.checked ? [...others, id] : others;
      if (next.length > COLD_MAX_ROOMS) {
        // #1241: refused, said, the card redrawn as the device holds it
        const elsewhere = chosen.length < COLD_MAX_ROOMS ? ' : un autre onglet en a déjà coché autant' : ''; // else this card already shows them
        message = { ok: false, text: `${COLD_MAX_ROOMS} pièces au plus${elsewhere}.` };
        return void mountColdSettings(card, repo, `[data-cold-room="${CSS.escape(id)}"]`);
      }
      update({ rooms: next }, `[data-cold-room="${CSS.escape(id)}"]`);
    });
  }
  const write = (value: string, done: string) => {
    message = { ok: true, text: 'En cours…' };
    mountColdSettings(card, repo);
    saveSecretText(repo(), COLD_SECRET, value, done)
      .then((text) => (message = { ok: true, text }))
      .catch((err: Error) => (message = { ok: false, text: err.message }))
      .finally(() => (card.isConnected ? mountColdSettings(card, repo) : rerender()));
  };
  card.querySelector('#cold-save')!.addEventListener('click', () => {
    const now = kept();
    const n = now.rooms.length;
    if (!n) return remount(); // emptied in another tab
    write(coldJson(now), `alerte de ${n} pièce${n > 1 ? 's' : ''}, elle s'applique à la prochaine collecte`);
  });
  card.querySelector('#cold-off')!.addEventListener('click', () => {
    write(JSON.stringify({ threshold: cfg.threshold, days: cfg.days, rooms: [] }), 'alerte désactivée à la prochaine collecte (l\'issue éventuelle se fermera)');
  });
}
