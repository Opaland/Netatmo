// Shell (#308): header (home name, data-status pill, ⚙), tab bar, sub-page bar with its back
// arrow; hash routing (router.ts) and Back; one event delegation (#257) that calls the handlers
// of the page shown (pages.ts) then those of the cards loaded on demand (events.ts); boot.
// Each view lives in src/views/, shared helpers in src/ui.ts, state in src/app.ts.
import { toCsv } from './aggregate';
import { type State, activeRooms, app, dropMovedNotes, ds, keepState, onDatasetOpened, onLock, rawDataset, setDataset, setRenderer, setState, state, stateKept } from './app';
import { darkTheme, disposeAll, fitToSheet, useChartPrefs } from './charts';
import { WrongPassphrase, decryptEnvelope } from './crypto';
import { type Dataset, NoData, clearDataCaches, dataDir, forgetKeys, load, openRemembered, readUpdated, recallKey } from './data';
import { type Ctl, cardHandlers, dispatch } from './events';
import { lazyAction } from './lazy';
import { clearMemo } from './memo';
import { onceReady, track, viewRendered } from './ready';
import { type Anchor, anchorNow, holdScroll, keepIfRedrawn, releaseScroll } from './hold-scroll';
import { framedHtml, isFramed } from './frame';
import { prefetchForOffline, unavailable, updateNetStatus } from './offline';
import { PAGES, currentSelection, dataStatus, keptFilterHtml } from './pages';
import { type Route, allowed, documentTitle, flatOf, parentOf, parseRoute, routeKey, simpleTabs, tabOf, titleOf, visibleTabs } from './router';
import { IdleLock, REMEMBER_DAYS, clearLockNotice, idleSince, lockMinutes, lockNotice, markIdleLock } from './session';
import { isIos, keyLoss, lossMessage, readMark, writeMark } from './storage';
import { type SwipeDir, onSwipe, step } from './swipe';
import { HOME_PERIODS, type HomePeriod, historyPeriod, screenPeriod } from './period-default';
import { historyPeriods } from './views/overview';
import { tenant } from './tenant';
import { downloadBlob, esc, filtered, keepFocusClear, lastDay, roomName, valuesFold } from './ui';
import { openError, renderLoading, renderLock, showApp, siteDown } from './views/lock';
import { toggleTerm, watchLexicon } from './lexicon';
import { dismissTip, finishOnboarding, needsOnboarding, readFlags, tipPending } from './onboarding';
import { onboardingHeader } from './views/onboarding';
import { SIMPLE_PAGES } from './views/proche';
import { followTabBar } from './tabbar';
import { closeAnonymised } from './views/report';
import * as settings from './views/settings';
import { html } from './trusted';
import { stateTone, tagClass } from './tag';
import { listenInstall } from './install';
import { createDataWatch, hideNewDataBanner, refreshData, showNewDataBanner } from './new-data';
import { startPwa } from './pwa';
import { APP_VERSION } from './version';
import { seenVersionNotice, showVersionNotice } from './version-notice';
import { nothingKept, renderOfflineScreen } from './views/offline-screen';
import { warmViews } from './views/lazy-views';
import { type IconName, icon, mountIcons } from './icons';
import './style.css';
import { alertHtml, filtersToggled, onRadioKey } from './components';
import { afterPress, watchPress } from './settle';
import { asideRedraw, typed } from './unsaved';

// #357: Chrome may offer the installation while the page is still loading: listen first.
listenInstall();

// #733: the icons live in icons.ts (one sprite, mounted before the first render).
mountIcons();

// ------------------------------------------------------------------ routing (#308)
/** Current route: the address bar first, else the last page shown (remembered), else Accueil. */
function currentRoute(): Route {
  const r = parseRoute(state.view) ?? { page: 'accueil' };
  return allowed(r, tenant().on);
}

/** History depth of the entry shown: the back arrow goes back only to a page of the app. */
const depth = () => (history.state as { depth?: number } | null)?.depth ?? 0;

/** Where the reader was in each entry left, by its rank `n`: once Back or Forward has moved, `history.state`
 * is the next entry's, so the one left (`at`) can no longer be written there. */
const left = new Map<number, number>();
let at = 0;
/** The state of the entry shown. */
const entry = (y?: number) => ({ depth: depth(), n: at, y });
const leave = () => left.set(at, Math.round(window.scrollY));

/** Go to a page: a new history entry (Back returns), the page remembered. */
export function navigate(key: string, replace = false) {
  const r = parseRoute(key);
  if (!r) return;
  const k = routeKey(allowed(r, tenant().on));
  if (replace) history.replaceState(entry(), '', `#${k}`);
  else if (`#${k}` !== location.hash) {
    leave();
    history.replaceState(entry(left.get(at)), ''); // where Back returns, a reload in between included
    history.pushState({ depth: depth() + 1, n: ++at }, '', `#${k}`);
  }
  if (k !== state.view) setState({ view: k });
}

/** The address changed (Back, Forward, a typed or shared address): show its page. */
function syncRoute() {
  if (!ds) return;
  const r = parseRoute(location.hash);
  if (!r) return; // an anchor of the page, not a route
  const k = routeKey(allowed(r, tenant().on));
  if (k !== state.view) leave();
  const to = history.state as { n?: number; y?: number } | null;
  at = to?.n ?? at + 1;
  if (!to) history.replaceState(entry(), ''); // an address typed: an entry of its own, after the one left
  if (k === state.view) return;
  closeSheets(); // Back leaves the sheet with its page: it stayed open, modal, over the next one
  backTo = left.get(at) ?? to?.y ?? null;
  setState({ view: k });
  backTo = null;
}
/** Modal sheets, removed rather than closed: their `close` gives the focus to a button of the page left. */
const closeSheets = () => document.querySelectorAll('dialog').forEach((d) => d.remove());
/** Back: where the reader was in the page shown again (its late cards make it tall enough only later). */
let backTo: number | null = null;
window.addEventListener('popstate', syncRoute);
window.addEventListener('hashchange', syncRoute);

let slide: SwipeDir | null = null;
let shownRoute: string | null = null;

/** Selector finding the focused control again after a re-render: its id, else its data-* attributes. */
function focusSelector(el: Element | null): string | null {
  if (!el || el === document.body || (el.isConnected && !app.contains(el))) return null; // detached: a card redrew it (#353)
  if (el.id) return `#${CSS.escape(el.id)}`;
  const data = [...el.attributes].filter((a) => a.name.startsWith('data-'));
  if (!data.length) return null;
  return `${el.tagName.toLowerCase()}${data.map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('')}`;
}

/** #309: theme of this device ([data-theme] on <html>, read by styles/tokens.css). */
function applyTheme() {
  const root = document.documentElement;
  if (state.theme === 'light' || state.theme === 'dark') root.dataset.theme = state.theme;
  else delete root.dataset.theme;
}

// #748: a term of the lexicon becomes touchable where it first appears in each card, on every page.
watchLexicon(app);

/** #316: the simple view has its own Accueil, Ma pièce and Aide; the other pages are shared. */
const pageOf = (r: Route) => (state.simple && SIMPLE_PAGES[r.page]) || PAGES[r.page];

/** #312: the contextual tip shown once after the first launch, on the list of rooms. */
function tipHtml(route: Route): string {
  if (!ds || state.simple || route.page !== 'pieces' || !tipPending(ds.source === 'demo')) return '';
  return `<p class="onb-tip" role="note"><span>Touchez une pièce pour son détail.</span> <button type="button" class="btn tertiary" data-tip-ok>Compris</button></p>`;
}

/**
 * #301: the selection (usage, rooms) found when the data opens was kept from the last visit: it is
 * recalled above the pages until it is reset or kept. null: not known yet (data not opened).
 */
let keptFilter: boolean | null = null;
onLock(() => (keptFilter = null));
function keptFilterBanner(): string {
  if (keptFilter === null) keptFilter = currentSelection() !== '';
  if (!keptFilter || state.simple) return '';
  const h = keptFilterHtml();
  if (!h) keptFilter = false; // reset since: the recall is over
  return h;
}

// ------------------------------------------------------------------ shell
function render() {
  aside.drawn();
  if (!ds) return;
  dropMovedNotes();
  applyTheme();
  const route = currentRoute();
  const key = routeKey(route);
  // the address bar follows the page (first render, or a page reached without a link)
  if (location.hash !== `#${key}`) history.replaceState(entry(), '', `#${key}`);
  const changed = shownRoute !== null && shownRoute !== key;
  const focus = changed ? null : focusSelector(document.activeElement);
  const home = homeOf(document.activeElement);
  // a redraw of the same page (a segment, a filter, a setting) keeps the reader where they were
  // #370: anchored on the control acted on, so that it stays where it was on screen
  const keepY = shownRoute === key ? anchorNow(focus) : null;
  const keepTab = changed && (document.activeElement as HTMLElement | null)?.closest?.('.tabs') ? focusSelector(document.activeElement) : null;
  disposeAll(app);
  useChartPrefs(state.chart); // #20
  const { meta } = ds;
  const tab = tabOf(route);
  const parent = parentOf(route);
  const tabs = state.simple ? simpleTabs(state.pinnedRoom) : visibleTabs(tenant().on);
  const s = dataStatus();
  const title = titleOf(route, roomName);
  // the three tabs of the simple view have no back arrow (Aide and the pinned room are tabs there)
  const simpleTab = state.simple && (route.page === 'aide' || (route.page === 'piece' && route.room === state.pinnedRoom));
  const sub = parent !== null && !simpleTab;
  const isOn = (k: string) => (state.simple ? k === key || (k === 'pieces' && route.page === 'piece') : k === tab);
  const demo = ds.source === 'demo';
  // #312: leaving the first launch by any way (link, Back, address) ends it; its tip goes once
  if (shownRoute?.startsWith('bienvenue') && route.page !== 'bienvenue' && !readFlags(demo).done) finishOnboarding(demo);
  if (route.page === 'piece' && tipPending(demo)) dismissTip(demo);
  if (route.page === 'bienvenue') {
    app.innerHTML = html`${onboardingHeader()}<main id="view" class="onboarding" data-page="${esc(key)}"></main>`;
    return finishRender(route, key, changed, focus, null, keepY);
  }
  const flat = flatOf(key);
  // #745: the notices, the sub-page title (back arrow, h1) and the view are one <main>: jumping to
  // the main content lands on the title, and nothing of the page lies outside a landmark (1.3.1, 2.4.1)
  const banner = document.getElementById('net-status'); // #664 (D97): kept from one view to the next
  app.innerHTML = html`
  <header class="top" data-swipe="${swipePeriod(route) ? 'period' : 'tab'}">
    <button type="button" class="btn secondary skip" data-skip>Aller au contenu</button>
    <div class="title">
      <p class="home-name">${esc(meta.home.name)}${ds.source === 'demo' ? ' <span class="tag tag-info">démo</span>' : ''}</p>
    </div>
    <div class="top-actions"><a class="${tagClass(stateTone(s.level), true)}" href="#etat" data-view="etat" title="État des données"><span class="dot" aria-hidden="true"></span><span class="tag-long">${esc(s.label)}</span><span class="tag-short">${esc(s.short)}</span><span class="sr-only"> : ${esc(s.text)}, voir l'état des données</span></a>
    <a class="icon-btn" href="#parametres" data-view="parametres" aria-label="Paramètres"${route.page === 'parametres' ? ' aria-current="page"' : ''}>${icon('settings')}</a></div>
  </header>
  <nav class="tabs${tabs.length === 3 ? ' three' : ''}" aria-label="Onglets" data-swipe="tab">
    ${tabs
      .map(
        ([k, l]) =>
          `<a href="#${k}" data-view="${k}" aria-label="${esc(l)}"${isOn(k) ? ' aria-current="page"' : ''}>${icon(state.simple && k.startsWith('piece') ? 'piece' : state.simple && k === 'aide' ? 'aide' : (k as IconName))}<span>${esc(l)}</span></a>`,
      )
      .join('')}
  </nav>
  <main>
  ${s.stale ? alertHtml('bad', `Données arrêtées au ${esc(s.date)} (il y a ${s.days} jours) : la collecte est peut-être en panne. ${state.simple ? '<a href="#aide">Qui appeler ?</a>' : '<a href="#etat">Voir pourquoi</a>'}`) : ''}
  ${!stateKept && key.startsWith('parametres') ? alertHtml('warn', 'Ce navigateur n’a pas pu enregistrer vos derniers réglages (stockage plein ou refusé) : ils seront perdus à la fermeture de l’application. Libérez de la place, puis refaites le changement.', { id: 'not-kept' }) : ''}
  <p class="offline" id="net-status" role="status" hidden></p>
  ${
    sub
      ? `<div class="subhead"><a class="back" href="#${parent}" data-back aria-label="Retour">${icon('back')}</a><h1 id="page-title" tabindex="-1">${esc(title)}</h1></div>`
      : ''
  }
  ${tipHtml(route)}
  ${keptFilterBanner()}
  <div id="view" data-page="${esc(key)}"${flat ? ` data-flat="${flat}"` : ''}></div>
  </main>`;
  // the same node, with its text: no blink, and nothing for a screen reader to announce again
  if (banner) document.getElementById('net-status')?.replaceWith(banner);
  finishRender(route, key, changed, focus, keepTab, keepY, home);
}

function finishRender(route: Route, key: string, changed: boolean, focus: string | null, keepTab: string | null, keepY: Anchor | null, home?: string) {
  document.title = documentTitle(route); // D100
  if (changed) closeAnonymised(); // #1140: kept while the report is shown, not beyond
  followTabBar(app.querySelector('.tabs')); // #747: the page keeps the height of the bar free
  renderView(document.getElementById('view')!, route);
  shownRoute = key;
  if (keepY !== null && !changed) holdScroll(keepY);
  if (changed) {
    releaseScroll();
    window.scrollTo(0, 0);
    if (backTo) holdScroll({ y: backTo, sel: null, top: 0 });
    // a sub-page announces itself: its title takes the focus; a tab keeps it on the tab bar
    queueMicrotask(() => {
      const t = keepTab ? app.querySelector<HTMLElement>(keepTab) : app.querySelector<HTMLElement>('#page-title');
      t?.focus({ preventScroll: true });
    });
  } else if (focus) {
    // #256: give the focus back to the control that had it (the page was redrawn around it).
    restoreFocus(focus, home);
  }
}

/**
 * #256 / #353: give the focus back to the control found by `sel` once the page or the card was
 * redrawn around it. A control drawn by a lazy card (Télétravail, Questions…) is not there yet:
 * once the view is ready, try again, opening the fold that holds it (room picker). A control that
 * its own gesture took away (« Retirer », « Afficher le détail ») leaves the focus to the title of
 * its card (`home`), else of the page: at the top of the document, the keyboard starts over.
 */
function restoreFocus(sel: string, home?: string) {
  const give = () => {
    if (document.activeElement && document.activeElement !== document.body) return true;
    const el = app.querySelector<HTMLElement>(sel);
    if (!el) return false;
    const fold = el.closest('details');
    if (fold && !fold.open) fold.open = true;
    el.focus({ preventScroll: true });
    return true;
  };
  const title = () => {
    const t = (home && document.getElementById(home)?.querySelector<HTMLElement>('h2')) || app.querySelector<HTMLElement>('#page-title');
    if (t) t.tabIndex = -1;
    t?.focus({ preventScroll: true });
  };
  queueMicrotask(() => give() || onceReady(() => give() || title()));
}

/** The card (its id) that holds a control, to come back to when the control is gone. */
const homeOf = (el: Element | null) => el?.closest('.card[id]')?.id;

function renderView(view: HTMLElement, route: Route) {
  const page = pageOf(route);
  if ('needsData' in page && page.needsData && !filtered().length) view.innerHTML = html`<p class="empty">Aucune donnée pour cette sélection. <button type="button" class="link" data-filter-reset>Tout afficher</button></p>`;
  else page.render(view, route);
  if (slide) view.classList.add(`slide-${slide}`);
  slide = null;
  void updateNetStatus(ds);
  document.body.classList.toggle('is-report', route.page === 'rapport' || route.page === 'parametres');
  document.body.classList.toggle('simple-nav', state.simple);
  viewRendered(); // #260: #view[data-ready] once its lazy cards and documents have settled
}

// #256: a value typed in a field is saved on change (Tab, Enter): the page is redrawn once the
// focus has moved on, so that it lands on the next field again (found by its id or data-*).
let deferred = false;
let pending = false;
let settling: HTMLElement | null = null;
const aside = asideRedraw(app, render); // #990, #1168, #1190
setRenderer(() => {
  if (!deferred) return render();
  if (pending) return;
  pending = true;
  const field = settling;
  setTimeout(() => {
    pending = false;
    // read once the change is over: Chromium has no active element while a date moves on to its next segment
    if (field && field === document.activeElement) redrawOnBlur(field);
    else if (field) afterPress((byPress) => (!byPress || field.isConnected) && render());
    else render();
  });
}, () => aside.ask());

/**
 * #981: a date typed at the keyboard changes at every digit; a redraw at each of them sent the
 * typing back to the first segment (15/11/2023 typed slowly was saved as 01/03/2023). A field marked
 * `data-settle` is saved at each change, but the page is drawn again only once the focus leaves it.
 */
const redrawAt = new WeakSet<HTMLElement>();
watchPress();
function redrawOnBlur(el: HTMLElement) {
  if (redrawAt.has(el)) return;
  redrawAt.add(el);
  const draw = (byPress: boolean) => {
    redrawAt.delete(el);
    if (!el.isConnected) return; // drawn by something else since: a click that acts, another screen
    // a list opened by that press would close under the finger: drawn once it is left
    const now = document.activeElement;
    if (byPress && now instanceof HTMLSelectElement && now !== el) redrawOnBlur(now);
    else render();
  };
  el.addEventListener('blur', () => afterPress(draw), { once: true });
}

// ------------------------------------------------------------------ events (#257: one delegation)
const pageHandlers = () => pageOf(currentRoute()).handlers ?? [];

/** Clicks of the shell itself: navigation, segments, filters, glossary, exports, lock. */
async function shellClick(el: HTMLElement, e: MouseEvent): Promise<boolean> {
  // a link to a page of the app: a history entry of its own (Back returns here)
  const a = el.closest<HTMLAnchorElement>('a[href^="#"]');
  if (a) {
    const href = a.getAttribute('href')!;
    if (!parseRoute(href)) return false; // an anchor in the page
    e.preventDefault();
    if (a.dataset.back !== undefined && depth() > 0) history.back();
    else navigate(href.slice(1), a.dataset.back !== undefined);
    return true;
  }
  if (el.dataset.skip !== undefined) {
    // #983: a button, not a link: the address of the app is its route
    const main = app.querySelector<HTMLElement>('main')!;
    main.tabIndex = -1; // for this time only: a click in the text must not give it the focus
    main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true });
    main.focus();
    return true;
  }
  if (el.dataset.view) {
    navigate(el.dataset.view);
    return true;
  }
  if (el.dataset.set) {
    setState({ [el.dataset.set]: el.dataset.value } as Partial<State>);
    return true;
  }
  if (el.dataset.rooms) {
    setState({ rooms: el.dataset.rooms === 'all' ? null : [] });
    document.querySelector<HTMLDetailsElement>('.rooms-picker')?.setAttribute('open', '');
    return true;
  }
  if (el.dataset.chartSettings !== undefined) {
    // #20: the « Réglages du graphique » sheet, loaded on first use
    const at = [...app.querySelectorAll('[data-chart-settings]')].indexOf(el);
    void track(import('./chart-sheet')).then((m) => ds && m.openChartSheet(at)); // #1144: not once locked
    return true;
  }
  if (el.dataset.filterReset !== undefined) {
    setState({ cat: 'all', rooms: null });
    return true;
  }
  if (el.dataset.filterKeep !== undefined) {
    keptFilter = false;
    render();
    app.querySelector<HTMLElement>('#page-title')?.focus();
    return true;
  }
  if (el.dataset.tipOk !== undefined) {
    dismissTip(ds?.source === 'demo');
    el.closest('.onb-tip')?.remove();
    app.querySelector<HTMLElement>('#page-title')?.focus();
    return true;
  }
  if (el.dataset.simpleExit) {
    // #316: leaving the simple view is confirmed in the page (no blocking dialog)
    const box = el.closest('.simple-exit');
    const confirm = box?.querySelector<HTMLElement>('.simple-confirm');
    if (el.dataset.simpleExit === 'ask' && confirm) {
      confirm.hidden = false;
      confirm.querySelector<HTMLElement>('[data-simple-exit=yes]')?.focus();
    } else if (el.dataset.simpleExit === 'no' && confirm) {
      confirm.hidden = true;
      box?.querySelector<HTMLElement>('[data-simple-exit=ask]')?.focus();
    } else if (el.dataset.simpleExit === 'yes') {
      setState({ simple: false });
      navigate('accueil');
    }
    return true;
  }
  // S-7.13: a glossary term of the simple mode shows its definition (and reads it aloud).
  if (el.dataset.term) {
    const def = toggleTerm(el);
    if (def) announce(def);
    return true;
  }
  if (!ds) return false;
  // S-9.7: long export, built locally from the decrypted data (lazy module)
  // S-6.6: anonymised research dataset (lazy dialog)
  if (el.dataset.research !== undefined) {
    void lazyAction(el, () => import('./views/research'), (m) => m.openResearch(), 'Export recherche');
    return true;
  }
  if (el.dataset.exportLong) {
    const d = ds;
    void lazyAction(el, () => import('./export'), (m) => m.downloadLong(d, el.dataset.exportLong as 'csv' | 'json'), 'Export long');
    return true;
  }
  if (el.id === 'export') {
    downloadBlob(new Blob(['﻿' + toCsv(filtered(), ds.meta.rooms)], { type: 'text/csv;charset=utf-8' }), `consommation-${lastDay()}.csv`);
    return true;
  }
  if (el.id === 'backup') {
    // #1172: a second click is ignored until the button says its own label again
    if (el.getAttribute('aria-disabled') === 'true') return true;
    el.setAttribute('aria-disabled', 'true');
    // S-1.15: lazy module, the envelopes are copied as served (opened only to check them).
    const label = el.textContent;
    el.textContent = 'Sauvegarde en cours…';
    try {
      const { downloadBackup, savedText } = await import('./backup');
      const { key } = ds;
      el.textContent = savedText(await downloadBackup(dataDir(ds.source), (env) => decryptEnvelope(env, key)));
    } catch (err) {
      el.textContent = `Sauvegarde impossible : ${err instanceof Error ? err.message : err}`;
    }
    announce(el.textContent); // the label of a button is not read again, and this one goes after 4 s
    setTimeout(() => {
      el.textContent = label;
      el.removeAttribute('aria-disabled');
    }, Math.max(4000, el.textContent!.length * 80)); // #1190: a reason or a warning, time to read it
    return true;
  }
  if (el.id === 'lock') {
    await lockApp();
    return true;
  }
  return false;
}

/** Changes of the shell: room selection, simple view, lock delay, pinned room, threshold. */
function shellChange(t: Ctl): boolean {
  if (t.dataset.lockAfter !== undefined) {
    setState({ lockAfter: lockMinutes(Number(t.value)) });
    idle.configure(state.lockAfter);
    return true;
  }
  if (t.dataset.pin !== undefined) {
    setState({ pinnedRoom: t.value || null });
    return true;
  }
  if (t.dataset.threshold !== undefined) {
    setState({ comfortThreshold: Number(t.value) });
    return true;
  }
  if (t.dataset.toggle === 'simple') {
    setState({ simple: (t as HTMLInputElement).checked });
    return true;
  }
  if (t instanceof HTMLInputElement && t.dataset.room) {
    const all = activeRooms().map((r) => r.id);
    const cur = new Set(state.rooms ?? all);
    if (t.checked) cur.add(t.dataset.room);
    else cur.delete(t.dataset.room);
    const rooms = all.filter((r) => cur.has(r));
    setState({ rooms: rooms.length === all.length ? null : rooms });
    // keep the picker open across the re-render
    document.querySelector<HTMLDetailsElement>('.rooms-picker')?.setAttribute('open', '');
    return true;
  }
  return false;
}

app.addEventListener('click', async (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('button, a, [data-view]');
  if (!el || !ds) return;
  const sel = el.matches('button') ? focusSelector(el) : null;
  const home = homeOf(el);
  if (await shellClick(el, e)) return;
  dispatch([...pageHandlers(), ...cardHandlers()], 'click', el, e);
  if (sel && !el.isConnected) restoreFocus(sel, home); // #353: a card redrawn around its own button
});

// #599: a card redrawn around its own control, in that control's own listener, keeps it on
// screen (the anchor is measured here, before the event reaches the control)
app.addEventListener('change', (e) => {
  const t = e.target as Ctl;
  if (ds && !typed(t)) keepIfRedrawn(e, t, focusSelector(t));
}, true);
app.addEventListener('click', (e) => {
  const b = ds ? (e.target as HTMLElement).closest('button') : null;
  keepIfRedrawn(e, b, focusSelector(b));
}, true);

app.addEventListener('change', (e) => {
  const t = e.target as Ctl;
  if (!ds) return;
  deferred = typed(t);
  settling = t.dataset.settle !== undefined ? t : null;
  if (deferred) viewRendered(); // not ready until the deferred redraw (#260)
  const sel = typed(t) ? null : focusSelector(t);
  try {
    if (shellChange(t)) return;
    dispatch([...pageHandlers(), ...cardHandlers()], 'change', t, e);
  } finally {
    deferred = false;
    if (sel) queueMicrotask(() => !t.isConnected && restoreFocus(sel)); // #353: a card redrawn around its own control
  }
});
app.addEventListener('input', (e) => ds && dispatch([...pageHandlers(), ...cardHandlers()], 'input', e.target, e));
app.addEventListener('submit', (e) => ds && dispatch([...pageHandlers(), ...cardHandlers()], 'submit', e.target, e));

app.addEventListener('toggle', (e) => {
  const t = e.target as HTMLElement;
  if (valuesFold(t)) t.open !== state.showTables && keepState({ showTables: t.open });
  else filtersToggled(t); // #736: the fold of a filter bar stays as left across redraws
}, true);

// #594 (WCAG 2.4.11): a focused element is never left under its pinned column nor the tab bar; and the
// « Pièces affichées » panel, drawn over the chart, closes when the focus leaves it (by Tab: the
// chart under it got the focus hidden). A re-render (no element gaining the focus) keeps it open.
document.addEventListener('focusin', keepFocusClear);
app.addEventListener('focusout', (e) => {
  const picker = (e.target as HTMLElement).closest<HTMLDetailsElement>('details.rooms-picker[open]');
  if (picker && e.relatedTarget instanceof Node && !picker.contains(e.relatedTarget)) picker.open = false;
});

// Redraw charts with the right colours (and patterns) when the OS theme or contrast flips.
for (const q of ['(prefers-color-scheme: dark)', '(prefers-contrast: more)', '(forced-colors: active)']) {
  window.matchMedia(q).addEventListener('change', () => ds && aside.ask());
}
// #984: on paper a chart is drawn at the width of the sheet; it takes its own back after. #966: paper
// is light: the colours of the page are the light ones for that time, and a chart drawn for the dark
// theme is inverted by the style sheet ([data-print-dark]); no state changes, nothing is drawn again
window.addEventListener('beforeprint', () => {
  if (darkTheme()) document.documentElement.dataset.printDark = '';
  document.documentElement.dataset.theme = 'light';
  fitToSheet(true);
});
window.addEventListener('afterprint', () => {
  delete document.documentElement.dataset.printDark;
  applyTheme();
  fitToSheet(false);
});

app.addEventListener('keydown', (e) => {
  if (onRadioKey(e)) return; // #741: a segmented control, one Tab stop, the arrows inside
  if (dispatch([...pageHandlers(), ...cardHandlers()], 'keydown', e)) return;
  // S-7.6: Escape closes an open fold (room picker…) and gives the focus back to its summary;
  // on a sub-page with nothing open, it goes back (#308).
  if (e.key !== 'Escape') return;
  const open = (e.target as HTMLElement).closest<HTMLDetailsElement>('details[open]') ?? app.querySelector<HTMLDetailsElement>('details.rooms-picker[open]');
  if (open) {
    open.open = false;
    open.querySelector<HTMLElement>('summary')?.focus();
    return;
  }
  if ((e.target as HTMLElement).closest('input, select, textarea')) return;
  app.querySelector<HTMLElement>('.subhead .back')?.click();
});

// ------------------------------------------------------------------ swipe (S-7.11)
/**
 * #348: the screens with one period (Accueil, Pièces and a room, Usages and its detail pages, Historique) change
 * it by a swipe on the header, the others change tab; the tab bar always changes tab. The
 * periods in the order of their control: swipe right for the next, longer one.
 */
function swipePeriod(route: Route): { list: [string, string][]; current: string; set(v: string): void } | null {
  if (route.page === 'accueil') return { list: HOME_PERIODS, current: screenPeriod('accueil', state.home), set: (v) => setState({ home: v as HomePeriod }) };
  if (route.page === 'usages' || route.page === 'usages-detail')
    return { list: HOME_PERIODS, current: screenPeriod('usages', state.meter), set: (v) => setState({ meter: v as HomePeriod }) };
  if (route.page === 'pieces' || route.page === 'piece')
    return { list: HOME_PERIODS, current: screenPeriod('pieces', state.pieces), set: (v) => setState({ pieces: v as HomePeriod }) };
  if (route.page === 'historique') return { list: historyPeriods(), current: historyPeriod(state.period, ds!.meta.years), set: (v) => setState({ period: v }) };
  return null;
}

/** Polite announcement for screen readers (the live region sits outside #app, never re-rendered). */
function announce(msg: string) {
  const el = document.getElementById('sr-status');
  if (el) el.textContent = msg;
}

onSwipe(app, (zone, dir) => {
  if (!ds || state.simple) return;
  const route = currentRoute();
  const p = zone === 'period' ? swipePeriod(route) : null;
  if (p) {
    // Swipe right: the next, longer period; swipe left: back to the shorter one.
    const next = step(
      p.list.map(([k]) => k),
      p.current,
      dir === 'right' ? 1 : -1,
    );
    if (!next) return;
    slide = dir;
    p.set(next);
    return announce(`Période : ${p.list.find(([k]) => k === next)?.[1] ?? next}`);
  }
  if (zone === 'tab') {
    const tabs = visibleTabs(tenant().on);
    const cur = tabOf(route) ?? 'accueil';
    const next = step(
      tabs.map(([v]) => v),
      cur,
      dir === 'left' ? 1 : -1,
    );
    if (!next) return;
    slide = dir;
    navigate(next);
    announce(`Onglet : ${tabs.find(([v]) => v === next)![1]}`);
  }
});

window.addEventListener('online', () => void updateNetStatus(ds));
window.addEventListener('offline', () => void updateNetStatus(ds));

// ------------------------------------------------------------------ lock (S-8.11)
/** Forget the decrypted data, the remembered key and the GitHub token, then show the lock screen. */
async function lockApp(idleFor = 0) {
  idle.stop();
  if (idleFor) markIdleLock(idleFor); // #334: the lock screen says why
  else clearLockNotice(); // locked on purpose: no stale explanation
  settings.forgetToken();
  if (ds?.source !== 'demo') await forgetKeys();
  setDataset(null);
  shownRoute = null;
  await start();
}
const idle = new IdleLock(() => void lockApp(state.lockAfter));
// chosen in another tab: followed at once (app.ts, which listens first, has it), not at a redraw that a form being filled puts off
window.addEventListener('storage', () => idle.follow(state.lockAfter));
// #255: once per decrypted dataset, not when the household view is toggled.
onDatasetOpened(() => idle.start(state.lockAfter));
onDatasetOpened(() => prefetchForOffline(ds!));
// #555: Historique's views, out of the first screen, loaded once it is drawn (browser idle)
onDatasetOpened(warmViews);
// #308: an address opened directly (shared link, Back after a reload) wins over the last page.
onDatasetOpened(() => {
  const r = parseRoute(location.hash);
  if (r) state.view = routeKey(r);
  left.clear();
  // the entries of before a lock or a reload keep their rank: a new series starts above them all
  at = (history.state as { n?: number } | null)?.n ?? Date.now();
  history.replaceState({ depth: 0, n: at }, '', location.href);
});
// #312: the first unlock on this device opens the first launch (never in the demo).
onDatasetOpened(() => {
  if (needsOnboarding(ds!.source === 'demo')) state.view = 'bienvenue';
  // a « Revoir la présentation » left half-way is not reopened on the next visit
  else if (state.view.startsWith('bienvenue') && !location.hash.startsWith('#bienvenue')) state.view = 'accueil';
});
// #232: the decrypted documents and what was computed from them are forgotten on lock.
onLock(clearDataCaches);
onLock(clearMemo);
onLock(closeAnonymised);
// #1144: a window left open (chart settings, research export) stays in the top layer, over the lock
// screen: the passphrase could not be typed. Removed, not closed: nothing to give the focus back to.
onLock(closeSheets);

// ------------------------------------------------------------------ boot
async function start() {
  applyTheme();
  // #237: inside another page's frame, no screen at all (clickjacking), only a way out.
  if (isFramed()) {
    app.innerHTML = html(framedHtml(location.href));
    return;
  }
  // #250: loading (decryption) and rendering fail for different reasons: a decryption error
  // is explained on the lock screen, a rendering error (a bug) gets its own error screen.
  let opened: Dataset;
  try {
    let key = await recallKey('data');
    // Away longer than the inactivity delay (tab closed, phone asleep): the key is forgotten.
    if (key && idleSince(state.lockAfter)) {
      markIdleLock(state.lockAfter);
      await forgetKeys();
      key = null;
    }
    if (!key) return await showLockScreen();
    renderLoading();
    opened = await openRemembered('data', key); // #139, #517: and what the device's notes are sealed with
  } catch (err) {
    if (err instanceof WrongPassphrase) await forgetKeys();
    renderLock(startError(err), !(err instanceof NoData));
    return;
  }
  showApp(opened); // #840: an error while installing it says so too
}

/** Lock screen, adapted to whether real data exists and to a key lost since the last visit. */
async function showLockScreen() {
  // S-7.9: a key remembered here but gone (erased by iOS / the browser, or expired).
  const mark = readMark();
  const loss = mark?.source === 'data' ? keyLoss(mark, false, Date.now(), REMEMBER_DAYS) : null;
  if (mark) writeMark(null);
  // Check whether real data exists to adapt the lock screen.
  let resp: Response;
  try {
    resp = await fetch('data/keyinfo.json', { cache: 'no-cache' });
  } catch {
    // #357: offline with nothing kept on this device: a screen that says so, not a form that fails
    if (!navigator.onLine && (await nothingKept())) return renderOfflineScreen(() => void start());
    // Offline, never cached: the form stays (the passphrase may work once online), with a word.
    return renderLock(navigator.onLine ? '' : unavailable('Données'), true);
  }
  const why = lockNotice() || lossMessage(loss, isIos(navigator.userAgent, navigator.maxTouchPoints)); // #334
  // only a missing file means that nothing was collected: a site that answers with an error keeps its form
  if (!resp.ok && resp.status !== 404) return renderLock(siteDown(resp.status), true, why);
  renderLock('', resp.ok, resp.ok ? why : '');
}

/** #250: why the remembered key did not open the data, in words. */
function startError(err: unknown): string {
  if (err instanceof WrongPassphrase) return 'La clé mémorisée ne déchiffre plus les données (phrase de passe changée ?) : saisissez la phrase de passe.';
  if (err instanceof NoData) return ''; // the lock screen already says that nothing was collected
  return openError(err);
}

// #357: registration, « new version » banner, check on coming back to the foreground (src/pwa.ts)
startPwa();
if (seenVersionNotice(localStorage, APP_VERSION)) showVersionNotice(APP_VERSION);

// New data since the unlock: looked for on coming back (and every half hour while looked at), offered
// by a banner, read in place on « Actualiser » (src/new-data.ts)
const dataWatch = createDataWatch({
  current: rawDataset,
  read: readUpdated,
  onNewer: (shown, mixed) =>
    showNewDataBanner(
      () =>
        refreshData(shown, {
          current: rawDataset,
          load: (old) => load(old.source, old.key),
          forget: () => {
            clearDataCaches();
            clearMemo();
          },
          show: showApp,
        }),
      mixed,
    ),
});
const lookForData = () => {
  if (document.visibilityState === 'visible') void dataWatch.check();
};
document.addEventListener('visibilitychange', lookForData);
window.addEventListener('online', lookForData);
setInterval(lookForData, 30 * 60_000);
onLock(hideNewDataBanner);
// #1164: opened on a slow network, a part of the screen may be older: offered at once
onDatasetOpened(() => {
  if (rawDataset()?.reading?.mixed) lookForData();
});

start();
