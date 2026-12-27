// #1054: the electrical panel as the app applies it: this device's draft (sealed with the data key,
// local-store.ts) while it is not saved for the household, else the household's panel (repository
// secret ELECTRIC_PANEL_JSON, sealed in the browser, copied into the encrypted meta by the nightly
// collection). The same two layers as the plan of the house (plan-state.ts); one reader, parsePanel.
import { ds, onDatasetLoaded, rawDataset, rerender } from '../app';
import type { Dataset } from '../data';
import { loadNote, saveNote } from '../local-store';
import { type Panel, panelJson, parsePanel } from '../panel';

export const PANEL_SECRET = 'ELECTRIC_PANEL_JSON';
const NOTE = 'panel-draft';
/** null: nothing kept on this device; an empty panel (no board) removes the household's. */
let draft: Panel | null = null;
let loadedFor: Dataset | null = null;
let persisted = true;
onDatasetLoaded(() => {
  draft = null;
  loadedFor = null;
});

/** The household's panel (ELECTRIC_PANEL_JSON → meta.electric_panel); null: none recorded. */
export const sharedPanel = (): Panel | null => parsePanel(((rawDataset() ?? ds)?.meta as { electric_panel?: unknown } | undefined)?.electric_panel);

/** This device's draft (null: none); read once per dataset, the page redrawn if there is one. */
export function panelDraft(): Panel | null {
  const d = ds;
  if (d && loadedFor !== d) {
    loadedFor = d;
    void loadNote<Panel | null>(NOTE, d.source, d.key, (v) => (v === null ? null : parsePanel(v)), null).then((v) => {
      if (v && ds === d && !draft) {
        draft = v;
        rerender();
      }
    });
  }
  return draft;
}

/** Keep (or drop, null) this device's version; false when it could not be saved (it lasts until locking). */
export async function setPanelDraft(p: Panel | null): Promise<boolean> {
  const d = ds!;
  const shared = sharedPanel();
  draft = p && (!shared || panelJson(p) !== panelJson(shared)) ? parsePanel(p) : null;
  persisted = await saveNote(NOTE, d.source, d.key, draft);
  return persisted;
}
export const panelPersisted = () => persisted;

/** What the app applies: this device's draft, else the household's panel; null: no panel. */
export const currentPanel = (): Panel | null => panelDraft() ?? sharedPanel();
