// #310: shared components of the design system (docs/design/composants.md, demo: composants.html).
// Each one is an HTML template: it returns a string where every value is escaped (#841: tested
// field by field with a hostile name, components.test.ts), to be placed
// in a view template that goes through `html` (trusted.ts, the only HTML sink). Styles in
// style.css (« components » section), colours and sizes from styles/tokens.css only.
import { escapeHtml as esc } from './charts';
import { hour as hourLabel, signedPct } from './glossary';
import { PERIOD_KEY, type PeriodScreen } from './period-default';
import { type IconName, icon } from './icons';

type Attrs = Record<string, string | number | boolean | null | undefined>;
/** ` data-x="1" aria-label="…"` from a map (null / undefined / false left out). */
export function attrs(a: Attrs = {}): string {
  return Object.entries(a)
    .filter(([, v]) => v !== null && v !== undefined && v !== false)
    .map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${esc(String(v))}"`))
    .join('');
}
const pctW = (v: number) => `${Math.max(0, Math.min(100, Math.round(v * 10) / 10))}%`;
/** Colour for a style attribute: a token name (« --usage-heating ») or a computed colour. */
export const color = (c: string) => esc(c.startsWith('--') ? `var(${c})` : c);

// ------------------------------------------------------------------ card
export interface CardOpts {
  title: string;
  /** Period and source, in grey under the title (« 12 derniers mois · compteur Linky »). */
  sub?: string;
  /** Small label on the right (« Simulation », « rédigée par l'IA »). */
  tag?: string;
  /** sim: dashed border; off: to turn on (greyed). */
  variant?: 'sim' | 'off';
  id?: string;
  /** Already-safe HTML of the content. */
  body: string;
  /** « Comment c’est calculé » (already-safe HTML). */
  how?: string;
}
export function card(o: CardOpts): string {
  const hid = o.id ? `${o.id}-title` : undefined;
  return `<section class="card${o.variant ? ` ${o.variant}` : ''}"${attrs({ id: o.id, 'aria-labelledby': hid })}>
  <div class="card-head"><h2${attrs({ class: 't-card', id: hid })}>${esc(o.title)}</h2>${o.tag ? `<span class="tag">${esc(o.tag)}</span>` : ''}</div>
  ${o.sub ? `<p class="card-sub">${esc(o.sub)}</p>` : ''}${o.body}${o.how ? howDetails('Comment c’est calculé', o.how) : ''}
</section>`;
}
/**
 * A fold with the look of « Voir les valeurs » (« Comment c’est calculé »…). Its toggle is not the
 * `showTables` preference: a values table goes in `tableToggle()` (ui.ts, `data-values`, #546).
 */
export const howDetails = (label: string, body: string) => `<details class="table-details"><summary>${esc(label)}</summary>${body}</details>`;

// ------------------------------------------------------------------ comparison and tile
/**
 * Change with its reference written out: « ▼ −16 % vs nov. 2025 au 8 ». `p` in %, null when
 * there is nothing to compare with. `goodWhenDown`: false for a measure where up is not bad.
 */
export function comparison(p: number | null, vs: string, opts: { none?: string; neutral?: boolean } = {}): string {
  if (p === null) return `<span class="delta neutral">${esc(opts.none ?? "pas de comparaison avec l'an dernier")}</span>`;
  const r = Math.round(p);
  const cls = opts.neutral || r === 0 ? 'neutral' : r > 0 ? 'up' : 'down';
  const arrow = icon(r === 0 ? 'equal' : r > 0 ? 'up' : 'down', 'inline');
  return `<span class="delta ${cls}">${arrow} <b>${signedPct(p)}</b> <span class="vs">${esc(vs)}</span></span>`;
}
export interface TileOpts {
  label: string;
  value: string;
  /** comparison() output or other safe HTML, under the value. */
  sub?: string;
  cls?: string;
  id?: string;
}
/**
 * KPI tile: label, key figure, one explicit comparison. #735: the label is not a heading (it
 * served three roles as a h3, and a h2 under a page title): a paragraph in the tile-label role
 * (.t-tile), the same look on every page; the heading levels go on without it (#745).
 */
export function tile(o: TileOpts): string {
  return `<article class="kpi${o.cls ? ` ${o.cls}` : ''}"${attrs({ id: o.id })}>
  <p class="t-tile">${esc(o.label)}</p>
  <p class="kpi-value">${esc(o.value)}</p>
  ${o.sub ? `<p class="kpi-sub">${o.sub}</p>` : ''}
</article>`;
}

// ------------------------------------------------------------------ gauge and share bar
export interface GaugeOpts {
  /** Accessible sentence (role=img). */
  label: string;
  value: number;
  max: number;
  /** Marker: what was expected at this date. */
  expected?: number | null;
  /** Hatched projection up to the end of the period. */
  projected?: number | null;
  /** Token or colour of the fill (default: --series-measure, #409: the accent is for actions). */
  color?: string;
  /** Texts under the track, left to right. */
  scale?: string[];
}
export function gauge(o: GaugeOpts): string {
  const w = (v: number) => pctW(o.max > 0 ? (v / o.max) * 100 : 0);
  return `<div class="gauge" role="img"${attrs({ 'aria-label': o.label })}${o.color ? ` style="--gauge-color:${color(o.color)}"` : ''}>
  <div class="track">${o.projected ? `<span class="proj" style="width:${w(o.projected)}"></span>` : ''}<span class="fill" style="width:${w(o.value)}"></span>${
    o.expected ? `<span class="mark" style="left:${w(o.expected)}"></span>` : ''
  }</div>
  ${o.scale?.length ? `<div class="scale" aria-hidden="true">${o.scale.map((s) => `<span>${esc(s)}</span>`).join('')}</div>` : ''}
</div>`;
}
/** Thin bar: share of one line in the total (decorative: the value is written next to it). */
export const shareBar = (pct: number, c: string) => `<span class="share-bar" aria-hidden="true"><i style="width:${pctW(pct)};background:${color(c)}"></i></span>`;

// ------------------------------------------------------------------ list
export interface RowOpts {
  title: string;
  sub?: string;
  value?: string;
  /** Colour key on the left: a square for a room or a series (#731, D114). */
  color?: string;
  /** #731 (D114): the colour says a state (good, to check, bad), drawn as a round dot, not a square. */
  state?: boolean;
  /** Share of the total under the subtitle (0-100). */
  share?: number;
  href?: string;
  /** Attributes of a button row (data-*); without href nor attrs, a plain row. */
  attrs?: Attrs;
}
export function listRow(o: RowOpts): string {
  const tag = o.href ? 'a' : o.attrs ? 'button' : 'div';
  const a = o.href ? attrs({ href: o.href }) : o.attrs ? ` type="button"${attrs(o.attrs)}` : '';
  return `<li><${tag} class="row"${a}>${o.color ? `<span class="swatch${o.state ? ' dot' : ''}" style="background:${color(o.color)}" aria-hidden="true"></span>` : '<span></span>'}<span><span class="t">${esc(o.title)}</span>${
    o.sub ? `<span class="s">${esc(o.sub)}</span>` : ''
  }${o.share !== undefined ? shareBar(o.share, o.color ?? '--series-measure') : ''}</span><span class="v">${esc(o.value ?? '')}</span>${
    tag === 'div' ? '<span></span>' : '<span class="chev" aria-hidden="true">›</span>'
  }</${tag}></li>`;
}
export const list = (rows: RowOpts[], label?: string) => `<ul class="list"${attrs({ 'aria-label': label })}>${rows.map(listRow).join('')}</ul>`;

// ------------------------------------------------------------------ controls
/**
 * Segmented control (2-4 options, role=radiogroup); wraps instead of overflowing (#319). By
 * default each option sets the state `name` (data-set, data-value); `optAttrs` gives an option
 * its own attributes instead, for a view that handles the click itself (#517: « Mon défi »).
 */
export function seg<T extends string>(name: string, value: T, options: [T, string][], label: string, optAttrs?: (v: T) => Attrs): string {
  // #741: one Tab stop per group (roving tabindex), on the checked option, or the first if none is
  const stop = options.some(([v]) => v === value) ? value : options[0]?.[0];
  return `<div class="seg" role="radiogroup" aria-label="${esc(label)}">${options
    .map(
      ([v, l]) =>
        `<button type="button" role="radio" aria-checked="${v === value}" tabindex="${v === stop ? 0 : -1}"${attrs(optAttrs ? optAttrs(v) : { 'data-set': name, 'data-value': v })}>${esc(l)}</button>`,
    )
    .join('')}</div>`;
}

/**
 * #741 (WAI-ARIA APG « Radio Group », WCAG 4.1.2 and 2.1.1): the option a key moves to from the
 * focused one, or null for a key the group leaves alone. → ↓ next, ← ↑ previous, both wrapping;
 * Début (Home) the first, Fin (End) the last.
 */
export function radioStep(key: string, index: number, count: number): number | null {
  if (count < 1 || index < 0) return null;
  if (key === 'ArrowRight' || key === 'ArrowDown') return (index + 1) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/** #741: mark `option` checked in its group, in place, and move the group's one Tab stop to it. */
export function checkRadio(option: HTMLElement) {
  const group = option.closest('[role=radiogroup]');
  group?.querySelectorAll<HTMLElement>('[role=radio]').forEach((r) => {
    r.setAttribute('aria-checked', String(r === option));
    r.tabIndex = r === option ? 0 : -1;
  });
}

/**
 * #741: the keys of every segmented control (seg() above), one listener for the app and the
 * components page. The arrow checks the option it lands on, as a click would (the same handlers
 * run, and the page may be redrawn around it): the focus moves first, so that a redraw gives it
 * back to that option. true when the key was the group's.
 */
export function onRadioKey(e: KeyboardEvent): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey) return false;
  const from = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[role=radio]');
  const group = from?.closest('[role=radiogroup]');
  if (!from || !group) return false;
  const options = [...group.querySelectorAll<HTMLElement>('[role=radio]')].filter((r) => !r.hasAttribute('disabled') && r.getAttribute('aria-disabled') !== 'true');
  const next = radioStep(e.key, options.indexOf(from), options.length);
  if (next === null) return false;
  e.preventDefault(); // the arrows, Home and End would scroll the page
  const to = options[next];
  if (to === from && from.getAttribute('aria-checked') === 'true') return true;
  to.focus();
  to.click();
  return true;
}
/** #427: the label of what a card counts, written here only (design-usage.test.ts refuses it elsewhere). */
const COUNTED = 'Compté :';
/** « Compté : … » as HTML, for a line that already exists (`text` is HTML). */
export const countedInner = (text: string) => `<span class="counted-k">${COUNTED}</span> ${text}`;
/** « Compté : … » under a card title: what its figures count (period, scope). `text` is HTML. */
export const countedNote = (text: string) => `<p class="counted">${countedInner(text)}</p>`;
/** « Compté : … » as plain text (a scope line, a card subtitle, escaped by its caller). */
export const countedText = (text: string) => `${COUNTED} ${text}`;
/** The secondary filters of a filter bar, folded under one line (#736): what they hold, as HTML. */
export interface PeriodBarMore {
  /** The current choices, in words, said on the folded line (« 2025 · Mois · Par usage »). */
  summary: string;
  /** The controls (already escaped HTML). */
  body: string;
}
/** #736: the screens whose fold of secondary filters is open, kept across the redraws of a view. */
const moreOpen = new Set<string>();
/** Called on every `toggle` of the page: remembers an opened or closed filter fold; false for other folds. */
export function filtersToggled(el: Element): boolean {
  if (!(el instanceof HTMLDetailsElement) || !el.classList.contains('filters-more')) return false;
  const screen = el.closest<HTMLElement>('[data-period-bar]')?.dataset.periodBar;
  if (!screen) return false;
  if (el.open) moreOpen.add(screen);
  else moreOpen.delete(screen);
  return true;
}
/**
 * #736 (D115, proposée, à confirmer): THE filter bar of a screen, the only period control of the
 * app (period-bar.test.ts refuses another): the period in segments on one line (its `data-set` is
 * the state key of the screen, PERIOD_KEY), the secondary filters (usage, granularity…) folded under
 * one line that says them, then the scope line (« Novembre 2026, du 1er au 8 · … », escaped;
 * `after`: trusted HTML at its end, a « Tout compter » button). At 390 px: two rows of controls
 * at most (e2e/demo.mjs measures what is painted). Choices and defaults: period-default.ts.
 */
export function periodBar<T extends string>(o: { screen: PeriodScreen; value: T; options: [T, string][]; scope?: string; after?: string; more?: PeriodBarMore }): string {
  const more = o.more
    ? `<details class="fold filters-more"${moreOpen.has(o.screen) ? ' open' : ''}><summary>Filtres <span class="filters-now">· ${esc(o.more.summary)}</span></summary><div class="controls">${o.more.body}</div></details>`
    : '';
  const scope = o.scope || o.after ? `<p class="scope" aria-live="polite">${esc(o.scope ?? '')}${o.after ?? ''}</p>` : '';
  return `<div class="periodbar" data-period-bar="${esc(o.screen)}" data-period="${esc(o.value)}">${seg(PERIOD_KEY[o.screen], o.value, o.options, 'Période')}${more}${scope}</div>`;
}
/** Toggle chip (multiple choice, aria-pressed). */
export function chip(label: string, pressed: boolean, a: Attrs = {}, swatch?: string): string {
  return `<button type="button" class="chip" aria-pressed="${pressed}"${attrs(a)}>${swatch ? `<span class="swatch" style="background:${color(swatch)}" aria-hidden="true"></span>` : ''}${esc(label)}</button>`;
}
/**
 * Switch: a checkbox with role="switch" (same change event as a checkbox). The only on / off
 * control of the app (#317: replaces the old `.toggle` and `.check` boxes). `sub`: grey detail
 * after the label; `swatch`: colour key before it (a room).
 */
export function switchField(label: string, checked: boolean, a: Attrs = {}, extra: { sub?: string; swatch?: string } = {}): string {
  const key = extra.swatch ? `<span class="swatch" style="background:${color(extra.swatch)}" aria-hidden="true"></span>` : '';
  const sub = extra.sub ? ` <small class="muted">${esc(extra.sub)}</small>` : '';
  return `<label class="switch"><span>${key}${esc(label)}${sub}</span><input type="checkbox" role="switch"${attrs(a)}${checked ? ' checked' : ''}></label>`;
}
/** One answer of a short list where only one applies (native radio: same change event). */
export function radioField(label: string, checked: boolean, a: Attrs = {}): string {
  return `<label class="radio"><input type="radio"${attrs(a)}${checked ? ' checked' : ''}><span>${esc(label)}</span></label>`;
}
/** Message of a form, next to its button: empty until an action fills it (live region). */
export const formMsg = (text: string, a: Attrs = {}) => `<p class="form-msg"${attrs({ role: 'alert', ...a })}>${esc(text)}</p>`;

// ------------------------------------------------------------------ messages and states
const ICON = { info: 'info', warn: 'warning', bad: 'bang', good: 'check' } as const satisfies Record<string, IconName>;
/** The icon of a state (info, warn, bad, good), decorative: the words next to it say the state. */
export const stateIcon = (kind: keyof typeof ICON) => `<span class="ico ico-${kind}" aria-hidden="true">${icon(ICON[kind], 'inline')}</span>`;
/** Alert (info, warn, bad, good): icon, short title, text, optional action (safe HTML). */
export function alert(kind: keyof typeof ICON, title: string, text = '', action = ''): string {
  const role = kind === 'bad' ? 'alert' : 'note';
  return `<div class="alert${kind === 'info' ? '' : ` ${kind}`}" role="${role}"><span class="ico" aria-hidden="true">${icon(ICON[kind], 'inline')}</span><div><p><b>${esc(title)}</b></p>${
    text ? `<p>${esc(text)}</p>` : ''
  }${action}</div></div>`;
}
/**
 * Alert whose content is already-safe HTML (a sentence with <strong>, a link, several
 * paragraphs): same look and roles as alert(); `a` adds an id or replaces the role (a message
 * that is a status, not an error); `title`: the short title in bold, as in alert() (#401).
 * #317: replaces the old `.notice` and `.stale` blocks.
 */
export function alertHtml(kind: keyof typeof ICON, body: string, a: Attrs = {}, title = ''): string {
  const content = /^\s*<(p|ul|ol|div|details)\b/.test(body) ? body : `<p>${body}</p>`;
  return `<div class="alert${kind === 'info' ? '' : ` ${kind}`}"${attrs({ role: kind === 'bad' ? 'alert' : 'note', ...a })}><span class="ico" aria-hidden="true">${icon(ICON[kind], 'inline')}</span><div>${
    title ? `<p><b>${esc(title)}</b></p>` : ''
  }${content}</div></div>`;
}
/**
 * #579: the one wording of a wait, « Chargement… » or « Chargement de la courbe de charge… ».
 * Written nowhere else (attente.test.ts): a wait is said through `waiting()`, or inside a
 * zone that is already announced (`aria-live`), the only places allowed to call this.
 */
export const loadingText = (what = '') => `Chargement${what ? ` ${what}` : ''}…`;
/**
 * #593: a wait after the name of what is waited for, « Bilan des données : calcul… », or alone
 * in a folded summary, « chargement… ». Same rule as `loadingText`: said through `statusLine()`.
 */
export const pendingText = (label = '', verb: 'chargement' | 'calcul' = 'chargement') => `${label ? `${label} : ` : ''}${verb}…`;
/**
 * #579: a short line that a screen reader announces when it appears (role="status"): a wait, or
 * the failure that replaces it. Same look as the lines it replaces (`hint muted`; `empty` for a
 * whole page); the zone that waits carries aria-busy where it is ours (lazy.ts `lazyView`).
 */
export function statusLine(text: string, cls = 'hint muted', tag: 'p' | 'span' = 'p'): string {
  return `<${tag} class="${esc(cls)}" role="status">${esc(text)}</${tag}>`;
}
/** #579: `statusLine(loadingText(what))`, the wait of a card or a page. */
export const waiting = (what = '', cls?: string, tag?: 'p' | 'span') => statusLine(loadingText(what), cls, tag);
const STATE_ICON = { empty: 'todo', loading: 'loading', error: 'bang', offline: 'offline' } as const satisfies Record<string, IconName>;
/** Empty, loading, error or offline state of a card (same classes as the lazy cards, lazy.ts). */
export function stateBlock(kind: keyof typeof STATE_ICON, text: string, action = ''): string {
  return `<div class="state state-${kind}" role="${kind === 'error' ? 'alert' : 'status'}"${kind === 'loading' ? ' aria-busy="true"' : ''}><span class="ico" aria-hidden="true">${icon(STATE_ICON[kind], 'inline')}</span><p>${esc(text)}</p>${action}</div>`;
}

// ------------------------------------------------------------------ room
export interface NowOpts {
  /** Measured temperature, °C. */
  temp: number | null;
  /** Lines under it: [label, value] (« Consigne », « 19,0 °C »). */
  facts: [string, string][];
}
export function nowPanel(o: NowOpts): string {
  const t = o.temp === null ? '—' : o.temp.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `<div class="now"><p class="temp">${t}<small> °C</small></p><dl>${o.facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>`;
}
export interface Slot {
  from: number;
  to: number;
  kind: 'comfort' | 'eco';
}
/**
 * Schedule of the day on 24 h: comfort / eco slots over the hatched off-peak hours, a line at
 * the current hour. Hours as decimals (6.5 = 6 h 30). The text alternative lists the slots.
 */
export function scheduleBand(o: { slots: Slot[]; offPeak?: [number, number][]; now?: number; label: string }): string {
  const x = (h: number) => pctW((h / 24) * 100);
  const span = (a: number, b: number) => `left:${x(a)};width:${pctW(((b - a) / 24) * 100)}`;
  const parts = (ranges: [number, number][]) => ranges.flatMap(([a, b]) => (b > a ? [[a, b]] : [[a, 24], [0, b]]));
  return `<div class="sched" role="img"${attrs({ 'aria-label': o.label })}><div class="lane">${parts(o.offPeak ?? [])
    .map(([a, b]) => `<i class="hc" style="${span(a, b)}"></i>`)
    .join('')}${o.slots.map((s) => `<i class="${s.kind}" style="${span(s.from, s.to)}"></i>`).join('')}${
    o.now !== undefined ? `<i class="now-line" style="left:${x(o.now)}"></i>` : ''
  }</div><div class="hours" aria-hidden="true">${[0, 6, 12, 18, 24].map((h) => `<span>${hourLabel(h === 24 ? 0 : h)}</span>`).join('')}</div></div>`;
}

// ------------------------------------------------------------------ legend
export interface LegendItem {
  label: string;
  color: string;
  /** swatch (default), hatch: partial period, line: dashed reference. */
  kind?: 'swatch' | 'hatch' | 'line';
}
export function legend(items: LegendItem[]): string {
  return `<p class="legend">${items
    .map((i) => {
      const k = i.kind ?? 'swatch';
      const style = k === 'swatch' ? `background:${color(i.color)}` : `color:${color(i.color)}`;
      return `<span><i${k === 'swatch' ? '' : ` class="${k}"`} style="${style}" aria-hidden="true"></i>${esc(i.label)}</span>`;
    })
    .join('')}</p>`;
}
