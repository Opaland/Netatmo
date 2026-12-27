// #804: Historique › « Le logement face au froid », the card « Vitesse de refroidissement des
// pièces », loaded on demand with its half hours (the last twelve months of room30). What a room
// loses per hour once its radiator stops, at a gap of 10 °C with outdoors (D155), the rooms ranked
// from the fastest to the slowest, each one linked to its page. The rules are in ../cooling.ts.
import { datasetDoc, ds } from '../app';
import { countedNote, howDetails, statusLine, waiting } from '../components';
import { IDLE_WH, MAX_SPREAD, MIN_GAP, MIN_HOURS, MIN_NIGHTS, type RoomCooling, SKIP_SLOTS, WARMING, clockShift, coolingByRoom, lossAt10, nightOutdoor, timeConstant } from '../cooling';
import { type Dataset, loadRoom30 } from '../data';
import { periodBounds, periodLine, rangeLabel } from '../glossary';
import { SHARP_FALL } from '../room30';
import { routeKey } from '../router';
import { html } from '../trusted';
import { esc, nf0, nf2, table } from '../ui';

/** D156: the nights read are those of the last twelve months of the data. */
const PERIOD = '12m';
const TITLE = 'Vitesse de refroidissement des pièces';

interface Loaded {
  from: string;
  to: string;
  rooms: RoomCooling[];
}

const lastOf = (d: Dataset) => d.meta.last_day ?? d.records[d.records.length - 1]?.day ?? '';

const found = datasetDoc<Loaded>(async (d) => {
  const [from, to] = periodBounds(PERIOD, lastOf(d));
  const r30 = await loadRoom30(d, from);
  const tz = d.meta.home.timezone || 'Europe/Paris';
  return { from, to, rooms: coolingByRoom(r30, nightOutdoor(d.weather), { from, to, shift: (day) => clockShift(day, tz) }) };
});

const deg = (v: number) => `${nf2.format(Math.round(v * 100) / 100)}\u00a0°C`;
const perHour = (k: number) => `${deg(lossAt10(k))} par heure`;

/** The card: its period on the right of its title, like every card of Historique (#299). */
const section = (to: string, body: string, how = '') => `<section class="card" id="cooling-card" aria-labelledby="cooling-card-title">
  <div class="card-head"><h2 class="t-card" id="cooling-card-title">${TITLE}</h2>${to ? `<span class="card-period">${esc(periodLine(PERIOD, to))}</span>` : ''}</div>
  ${body}${how ? howDetails('Comment c’est calculé', how) : ''}
</section>`;

const HOW = `<p class="hint">Une pièce dont le radiateur s’arrête perd sa chaleur d’autant plus vite qu’il fait froid dehors. L’appli lit les relevés à la demi-heure de chaque radiateur (température de sa sonde, énergie consommée) et retient, entre 21 h et 7 h, les nuits où le radiateur ne consomme rien pendant au moins ${nf0.format(SKIP_SLOTS / 2 + MIN_HOURS)} heures de suite (moins de ${nf0.format(IDLE_WH)} Wh par demi-heure), juste après avoir chauffé. La première heure n’est pas lue (le radiateur est encore chaud sous sa propre sonde) ; il faut ensuite ${nf0.format(MIN_HOURS)} heures de mesure au moins.</p>
  <p class="hint">Pour chaque nuit, la baisse de température est rapportée à l’écart moyen avec dehors, puis ramenée à un écart de 10 °C, pour comparer une nuit douce et une nuit de gel. Le chiffre d’une pièce est la <strong>médiane</strong> de ses nuits (une nuit à part ne le déplace pas) ; la fourchette est celle où tombe la moitié des nuits. La « constante de temps » dit la même chose autrement : le temps qu’il faudrait à la pièce, sans chauffage, pour perdre environ les deux tiers de son écart avec dehors.</p>
  <p class="hint">Nuits écartées : une chute de ${nf2.format(SHARP_FALL)} °C ou plus en une heure (fenêtre ouverte) ; une pièce qui gagne ${nf2.format(WARMING)} °C ou plus sans son radiateur (poêle, autre source de chaleur) ; moins de ${nf0.format(MIN_GAP)} °C d’écart avec dehors (trop peu à mesurer) ; un trou dans les relevés. Le changement d’heure est compté en heures réelles. Sous ${nf0.format(MIN_NIGHTS)} nuits, aucun chiffre n’est affiché ; si les nuits ne se ressemblent pas (fourchette de plus de ${nf0.format(MAX_SPREAD * 100)}\u00a0% du chiffre), il est dit « incertain ».</p>
  <p class="hint"><strong>Ce que ce chiffre ne sait pas.</strong></p>
  <ul class="plain hint">
    <li><strong>La chaleur des pièces voisines</strong> : une pièce entourée de pièces chauffées perd moins vite que ses murs ne le feraient seuls ; si toute la maison baisse en même temps, elle perd plus vite qu’une nuit où elle seule s’arrête.</li>
    <li><strong>Une pièce non chauffée à côté</strong> (garage, cellier, cage d’escalier) : la pièce perd vers elle, sans que ses murs extérieurs soient en cause.</li>
    <li><strong>Le soleil</strong> : seules les nuits sont lues ; un mur chauffé par le soleil de l’après-midi rend encore sa chaleur le soir.</li>
    <li><strong>La sonde est celle du radiateur</strong>, pas celle du milieu de la pièce ; un radiateur à inertie reste tiède après l’arrêt (la première heure est écartée pour cela).</li>
    <li><strong>La température de dehors est celle du jour</strong> (moyenne du jour et minimum du lendemain matin), pas celle de chaque heure : une erreur déplace toutes les pièces ensemble, pas leur classement.</li>
    <li><strong>Les nuits sans relance seulement</strong> : une pièce qui perd très vite relance son radiateur plus tôt les nuits de grand froid, et ces nuits-là ne sont pas lues.</li>
  </ul>
  <p class="hint">Ce n’est pas un diagnostic de performance énergétique : c’est un classement des pièces entre elles, une piste pour savoir où regarder d’abord (fenêtre, mur au nord, porte).</p>`;

const SKIP_WORDS: [keyof RoomCooling['skipped'], string][] = [
  ['window', 'fenêtre ouverte'],
  ['warming', 'autre source de chaleur'],
  ['mild', 'trop douce'],
  ['short', 'trop courte'],
  ['outdoor', 'sans température de dehors'],
];
/** « fenêtre ouverte : 2 ; trop douce : 5 », or « aucune ». */
function skippedText(r: RoomCooling): string {
  const parts = SKIP_WORDS.filter(([k]) => r.skipped[k] > 0).map(([k, why]) => `${why}\u00a0: ${nf0.format(r.skipped[k])}`);
  return parts.length ? parts.join(' ; ') : 'aucune';
}

/** « La chambre perd le plus vite… »: the first line, only from rooms whose figure holds. */
function verdict(rows: { name: string; r: RoomCooling }[]): string {
  const sure = rows.filter((x) => x.r.verdict === 'ok');
  if (!sure.length) return '';
  const fast = sure[0];
  const slow = sure[sure.length - 1];
  const ratio = fast.r.k! / slow.r.k!;
  const versus =
    sure.length > 1 && ratio >= 1.15
      ? `, ${nf2.format(Math.round(ratio * 10) / 10)} fois plus vite que <strong>${esc(slow.name)}</strong> (${perHour(slow.r.k!)})`
      : sure.length > 1
        ? ` ; les autres pièces mesurées perdent à peu près aussi vite`
        : '';
  return `<p id="cooling-verdict"><strong>${esc(fast.name)}</strong> perd le plus vite sa chaleur : <strong>${perHour(fast.r.k!)}</strong> quand il fait 10 °C de moins dehors, radiateur arrêté${versus}.</p>`;
}

export function renderCooling(el: HTMLElement) {
  const d = ds;
  if (!d) return;
  if (!(d.meta.room30_years ?? []).length) {
    el.innerHTML = html(section('', `<p class="hint muted">Pas encore de relevés à la demi-heure : la collecte les ajoute nuit après nuit, et cette carte se remplit avec eux.</p>`));
    return;
  }
  const loaded = found.get(d, () => el.isConnected && renderCooling(el));
  if (!loaded) {
    el.innerHTML = html(section(lastOf(d), found.status(d) === 'failed' ? statusLine('Relevés à la demi-heure indisponibles.') : waiting('des relevés à la demi-heure')));
    return;
  }
  const byRoom = new Map(loaded.rooms.map((r) => [r.room, r]));
  const none = (room: string): RoomCooling => ({ room, nights: [], skipped: { short: 0, window: 0, warming: 0, mild: 0, outdoor: 0 }, k: null, low: null, high: null, verdict: 'few' });
  const groups = new Set(d.roomMap?.values() ?? []);
  // the heating rooms shown (the household view may have merged the bedrooms: no figure for a group)
  const rows = d.meta.rooms
    .filter((room) => room.category === 'heating' && !groups.has(room.id))
    .map((room) => ({ id: room.id, name: room.name, r: byRoom.get(room.id) ?? none(room.id) }))
    .sort((a, b) => (a.r.k === null ? 1 : 0) - (b.r.k === null ? 1 : 0) || (b.r.k ?? 0) - (a.r.k ?? 0));
  const grouped = !!d.roomMap?.size;
  const nights = rows.flatMap((x) => x.r.nights.map((n) => n.night)).sort();
  const link = (x: { id: string; name: string }) => `<a href="#${esc(routeKey({ page: 'piece', room: x.id }))}">${esc(x.name)}</a>`;
  const few = (r: RoomCooling) => `pas assez de nuits (${nf0.format(r.nights.length)} sur ${nf0.format(MIN_NIGHTS)})`;
  const main = rows.map((x) => {
    const r = x.r;
    if (r.k === null) return [link(x), few(r), '—', nf0.format(r.nights.length)];
    return [
      link(x),
      r.k > 0 ? `${perHour(r.k)}${r.verdict === 'uncertain' ? ' (incertain)' : ''}` : 'pas de perte mesurable (incertain)',
      `${deg(lossAt10(r.low!))} à ${deg(lossAt10(r.high!))}`,
      nf0.format(r.nights.length),
    ];
  });
  const detail = rows.map((x) => [esc(x.name), x.r.k !== null && x.r.k > 0 ? `${nf0.format(timeConstant(x.r.k))}\u00a0h` : '—', nf0.format(x.r.nights.length), skippedText(x.r)]);
  const period = nights.length ? `nuits sans chauffe ${rangeLabel(nights[0], nights[nights.length - 1])}` : `aucune nuit lisible ${rangeLabel(loaded.from, loaded.to)}`;
  el.innerHTML = html(
    section(
      loaded.to,
      `
    ${countedNote(esc(`${period} · relevés à la demi-heure des radiateurs`))}
    ${verdict(rows) || `<p id="cooling-verdict" class="hint">Pas encore assez de nuits pour classer les pièces : il en faut ${nf0.format(MIN_NIGHTS)} par pièce, radiateur arrêté au moins ${nf0.format(SKIP_SLOTS / 2 + MIN_HOURS)} heures.</p>`}
    <p class="hint muted">De la pièce qui perd le plus vite à celle qui perd le moins vite. Plus le chiffre est grand, plus la pièce se refroidit vite.${grouped ? ' Les chambres regroupées ne sont pas détaillées.' : ''}</p>
    ${table(['Pièce', 'Perte à 10 °C d’écart avec dehors', 'La moitié des nuits entre', 'Nuits lues'], main, 1, { stack: true })}
    ${howDetails('Constante de temps et nuits écartées', table(['Pièce', 'Constante de temps', 'Nuits lues', 'Nuits écartées'], detail, 1, { stack: true }))}`,
      HOW,
    ),
  );
}
