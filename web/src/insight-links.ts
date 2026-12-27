// #753: the rooms and schedules a text of the AI cites become links to their pages. The links are
// built here, by the app, from the names of the rooms kept in the data (and the pseudonyms the
// collector sent, « Pièce A »): the model never writes an address, and its text is never read as
// HTML (renderMarkdown escapes every segment, the links included). Pure functions, no DOM.
import { routeKey } from './router';

/** A word (a room's name, « planning ») and the address it opens (« #piece-r-salon »). */
export interface LinkTarget {
  word: string;
  href: string;
}

/** A piece of text: plain, or a word cited and its address. */
export type Segment = string | { text: string; href: string };

export interface RoomRef {
  id: string;
  name: string;
  category?: string;
}

/** Comfort starts and schedules are read in Outils → « Mes plannings ». */
export const PLANNING_HREF = `#${routeKey({ page: 'outil', tool: 'plannings' })}`;
const PLANNING_WORDS = ['planning', 'plannings', 'relance', 'relances'];

/** The name a text gives a water heater whose room is named after its place (collector `room_name`). */
const WATER_HEATER_NAME = 'Chauffe-eau';

/**
 * #855: names of rooms that are also everyday words (« l'entrée d'air », « pendant votre séjour »): cited
 * only with a capital letter, as the prompt gives them. A sentence that starts with one still links.
 */
const EVERYDAY = new Set(['entrée', 'séjour']);

/** One spelling for « Salle de bain », « salle  de BAIN »: the comparison of a word cited. */
const keyOf = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * The words to link in a text of the AI: each room under its name, a room's pseudonym (« Pièce A »,
 * in a text written before the names were put back) under the room its name designates, the water
 * heater under « Chauffe-eau » when there is exactly one, and the words of the schedules. A word that
 * would open two different pages (two rooms of the same name, a room named « Planning ») is left as
 * text: a link must not guess.
 */
export function insightTargets(rooms: RoomRef[], pseudonyms: Record<string, string> = {}): LinkTarget[] {
  const hrefs = new Map<string, Set<string>>();
  const words = new Map<string, string>();
  const add = (word: unknown, href: string) => {
    if (typeof word !== 'string') return; // a name read from decrypted data: a wrong type links nothing
    const k = keyOf(word);
    if (!k) return;
    if (!hrefs.has(k)) hrefs.set(k, new Set()), words.set(k, word.trim());
    hrefs.get(k)!.add(href);
  };
  // an id that has no address (half a UTF-16 pair: encodeURIComponent throws, #359) gives no link
  const roomHref = (id: string) => {
    try {
      return `#${routeKey({ page: 'piece', room: id })}`;
    } catch {
      return null;
    }
  };
  const linked = rooms.flatMap((r) => {
    const href = roomHref(r.id);
    return href ? [{ ...r, href }] : [];
  });
  for (const r of linked) add(r.name, r.href);
  const heaters = linked.filter((r) => r.category === 'water_heater');
  if (heaters.length === 1) add(WATER_HEATER_NAME, heaters[0].href);
  // the room a pseudonym's name designates, decided before the pseudonyms are added
  const byName = new Map([...hrefs].filter(([, h]) => h.size === 1).map(([k, h]) => [k, [...h][0]]));
  for (const [alias, name] of Object.entries(pseudonyms)) {
    if (!alias.startsWith('Pièce ') || typeof name !== 'string') continue;
    const href = byName.get(keyOf(name));
    if (href) add(alias, href);
  }
  for (const w of PLANNING_WORDS) add(w, PLANNING_HREF);
  return [...hrefs].filter(([, h]) => h.size === 1).map(([k, h]) => ({ word: words.get(k)!, href: [...h][0] }));
}

const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Cuts a text into plain pieces and the words of `targets` it cites, whole words only (« Salon » is not
 * cited by « Salons » nor by « Salon-cuisine »), whatever their case, the longest first (« Chambre
 * enfant » is one word, not « Chambre » followed by text). Joined back, the pieces give the text. The
 * words are read once: the cutter serves every line of a text.
 */
export function linkSplitter(targets: LinkTarget[]): (text: string) => Segment[] {
  const href = new Map<string, string | null>();
  for (const t of targets) {
    const k = keyOf(t.word);
    if (k) href.set(k, href.has(k) && href.get(k) !== t.href ? null : t.href);
  }
  const words = [...href].filter(([, h]) => h).map(([k]) => k).sort((a, b) => b.length - a.length);
  if (!words.length) return (text) => (text ? [text] : []);
  const alt = words.map((w) => w.split(' ').map(reEscape).join('\\s+')).join('|');
  const re = new RegExp(`(?<![\\p{L}\\p{N}_-])(?:${alt})(?![\\p{L}\\p{N}_-])`, 'giu');
  return (text) => {
    const out: Segment[] = [];
    let last = 0;
    for (const m of text.matchAll(re)) {
      const h = href.get(keyOf(m[0]));
      if (!h || (EVERYDAY.has(keyOf(m[0])) && /^\p{Ll}/u.test(m[0]))) continue;
      if (m.index > last) out.push(text.slice(last, m.index));
      out.push({ text: m[0], href: h });
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  };
}

/** `text` cut by `linkSplitter(targets)`, for a single text. */
export const splitLinks = (text: string, targets: LinkTarget[]): Segment[] => linkSplitter(targets)(text);
