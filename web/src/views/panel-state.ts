// #1054: the electrical panel as the app applies it: this device's draft (sealed with the data key,
// local-store.ts) while it is not saved for the household, else the household's panel (repository
// secret ELECTRIC_PANEL_JSON, sealed in the browser, copied into the encrypted meta by the nightly
// collection). The same two layers as the plan of the house (plan-state.ts); one reader, parsePanel.
import { ds, onDatasetLoaded, rawDataset, rerender } from '../app';
import type { Dataset } from '../data';
import { loadNote, noteKept, updateNote } from '../local-store';
import { merge } from '../merge';
import { type Panel, panelJson, parsePanel } from '../panel';

export const PANEL_SECRET = 'ELECTRIC_PANEL_JSON';
const NOTE = 'panel-draft';
/** null: nothing kept on this device; an empty panel (no board) removes the household's. */
let draft: Panel | null = null;
let loadedFor: Dataset | null = null;
/** The last change of this tab: an earlier one that ends its writing does not undo it. */
let last = 0;
onDatasetLoaded(() => {
  draft = null;
  loadedFor = null;
});

/** The household's panel (ELECTRIC_PANEL_JSON → meta.electric_panel); null: none recorded. */
export const sharedPanel = (): Panel | null => parsePanel(((rawDataset() ?? ds)?.meta as { electric_panel?: unknown } | undefined)?.electric_panel);

const validDraft = (v: unknown): Panel | null => (v === null ? null : parsePanel(v));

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
 * Keep the panel as changed here from the one shown (or drop this device's version, null); false when it could not
 * be saved (it lasts until locking). #1190: the change is put into what the device holds now (another tab).
 */
export async function setPanelDraft(p: Panel | null): Promise<boolean> {
  const d = ds!;
  const shared = sharedPanel();
  const own = (v: Panel) => (shared && panelJson(v) === panelJson(shared) ? null : parsePanel(v));
  const seen = currentPanel() ?? { boards: [] };
  const typed = p && (parsePanel(p) ?? { boards: [] });
  const mine = ++last;
  draft = typed && own(typed);
  const { value, kept } = await updateNote<Panel | null>(NOTE, d.source, d.key, validDraft, null, (now) => typed && own(merge(seen, typed, now ?? shared ?? { boards: [] })), (v) => v === null);
  if (ds === d && mine === last) draft = value;
  return kept;
}
export const panelPersisted = () => noteKept(NOTE, ds!.source);

/** What the app applies: this device's draft, else the household's panel; null: no panel. */
export const currentPanel = (): Panel | null => panelDraft() ?? sharedPanel();
