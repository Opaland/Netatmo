// #1054: the electrical panel as the app applies it: this device's draft (sealed with the data key,
// local-store.ts) while it is not saved for the household, else the household's panel (repository
// secret ELECTRIC_PANEL_JSON, sealed in the browser, copied into the encrypted meta by the nightly
// collection). The same two layers as the plan of the house (plan-state.ts); one reader, parsePanel.
import { ds, noteReplaced, onDatasetLoaded, rawDataset, rerender } from '../app';
import type { Dataset } from '../data';
import { loadNote, noteKept, settledNote, updateNote } from '../local-store';
import { merge } from '../merge';
import { type Panel, breakersOf, panelJson, parsePanel } from '../panel';

export const PANEL_SECRET = 'ELECTRIC_PANEL_JSON';
const NOTE = 'panel-draft';
/** null: nothing kept on this device; an empty panel (no board) removes the household's. */
let draft: Panel | null = null;
let loadedFor: Dataset | null = null;
/** The last change of this tab: an earlier one that ends its writing does not undo it. */
let last = 0;
/** What was shown before changes that did not fit (`panelFull`): they stay on the screen, and go with the next one. */
let unfit: Panel | null = null;
/** Notes read again: a change still being sealed was drawn without it. */
let reads = 0;
onDatasetLoaded(() => {
  if (unfit && ds && ds === loadedFor && !noteReplaced(NOTE)) return void again(unfit); // the notes read again (another tab): what is not kept is only here
  draft = null;
  unfit = null;
  loadedFor = null;
  reads++;
});

/** The household's panel (ELECTRIC_PANEL_JSON → meta.electric_panel); null: none recorded. */
export const sharedPanel = (): Panel | null => parsePanel(((rawDataset() ?? ds)?.meta as { electric_panel?: unknown } | undefined)?.electric_panel);

const validDraft = (v: unknown): Panel | null => (v === null ? null : parsePanel(v));

const count = (p: Panel | null) => p?.boards.reduce((n, b) => n + 1 + b.rows.length, breakersOf(p).length) ?? 0;

/** This device's draft (null: none); read once per dataset, the page redrawn if there is one. */
export function panelDraft(): Panel | null {
  const d = ds;
  if (d && loadedFor !== d) {
    loadedFor = d;
    void loadNote<Panel | null>(NOTE, d.source, d.key, validDraft, null).then((v) => {
      if (v && ds === d && !draft) {
        draft = v;
        rerender();
      }
    });
  }
  return draft;
}

/**
 * Keep the panel as changed here from `shown`, the one on the screen (or drop this device's version, null); false when it could not
 * be saved (it lasts until locking). #1190: the change is put into what the device holds now (another tab).
 */
export async function setPanelDraft(p: Panel | null, shown = currentPanel()): Promise<boolean> {
  const d = ds!;
  const shared = sharedPanel();
  const own = (v: Panel) => (shared && panelJson(v) === panelJson(shared) ? null : parsePanel(v));
  const seen = unfit ?? shown ?? { boards: [] };
  let full = false;
  const typed = p && (parsePanel(p) ?? { boards: [] });
  const mine = ++last;
  const before = reads;
  const change = (now: Panel | null) => {
    full = false;
    if (!typed) return null;
    const next = merge(seen, typed, now ?? shared ?? { boards: [] });
    full = count(next) > count(parsePanel(next));
    return full ? now : own(next);
  };
  draft = typed && own(typed);
  const { value, kept } = await updateNote<Panel | null>(NOTE, d.source, d.key, validDraft, null, change, (v) => v === null);
  if (ds === d && mine === last) {
    unfit = full ? seen : null;
    draft = full ? typed && own(typed) : value;
    if (before !== reads) rerender();
  }
  return kept;
}
/** The other tab may have made room: the changes that did not fit are tried again; still over, nothing is written. */
async function again(seen: Panel) {
  const d = ds!;
  const typed = currentPanel() ?? { boards: [] };
  const mine = last;
  const now = await loadNote<Panel | null>(NOTE, d.source, d.key, validDraft, null);
  if (ds !== d || mine !== last || !unfit) return;
  const next = merge(seen, typed, now ?? sharedPanel() ?? { boards: [] });
  if (count(next) > count(parsePanel(next))) return;
  await setPanelDraft(typed, seen);
  if (ds === d) rerender();
}
/** #1190: with what another tab added, the last changes go over the bounds of the panel: shown, not kept. */
export const panelFull = () => unfit !== null;
export const panelPersisted = () => noteKept(NOTE, ds!.source);

/** #1190: the panel to save for the household: as the device holds it, with what another tab is writing. */
export async function panelToSend(): Promise<Panel> {
  const d = ds!;
  const shared = sharedPanel();
  return (await settledNote<Panel | null>(NOTE, d.source, d.key, validDraft, null)) ?? shared ?? { boards: [] };
}

/** What the app applies: this device's draft, else the household's panel; null: no panel. */
export const currentPanel = (): Panel | null => panelDraft() ?? sharedPanel();
