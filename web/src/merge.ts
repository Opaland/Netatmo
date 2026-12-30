// #1190: a form kept whole on this device (the plan, the panel, the off-peak hours, the location) and
// two tabs: what is written is not the form as this tab shows it, but what was changed in it, put into
// what the device holds now (local-store.ts updateNote). Both changed the same field: the last one stays.

type Obj = Record<string, unknown>;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const idOf = (v: unknown) => (isObj(v) && typeof v.id === 'string' ? v.id : null);

/** `now` with what changed from `seen` (as shown before the gesture) to `typed` (after it). */
export function merge<T>(seen: T, typed: T, now: T): T {
  if (same(seen, typed)) return now;
  if (same(seen, now)) return typed;
  if (Array.isArray(seen) && Array.isArray(typed) && Array.isArray(now)) return ([...seen, ...typed, ...now].every((x) => idOf(x) !== null) ? byId(seen, typed, now) : byPlace(seen, typed, now)) as T;
  if (isObj(seen) && isObj(typed) && isObj(now)) {
    const out: Obj = { ...now };
    for (const k of new Set([...Object.keys(seen), ...Object.keys(typed)])) {
      if (same(seen[k], typed[k])) continue;
      if (Object.hasOwn(typed, k)) out[k] = merge(seen[k], typed[k], now[k]);
      else delete out[k];
    }
    return out as T;
  }
  return typed;
}

/** The items of a plan: each is found by its id. */
function byId(seen: Obj[], typed: Obj[], now: Obj[]): Obj[] {
  const find = (list: Obj[], x: Obj) => list.find((y) => y.id === x.id);
  const out = now.filter((x) => !find(seen, x) || find(typed, x)); // taken off here
  for (const t of typed) {
    // added in both tabs (the cellar): what each put in it
    const s = find(seen, t) ?? Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Array.isArray(v) ? [] : v]));
    const at = out.findIndex((y) => y.id === t.id);
    if (at >= 0) out[at] = merge(s, t, out[at]);
    else if (!find(seen, t) || !same(s, t)) out.push(t); // taken off there, changed here: kept
  }
  return out;
}

/** The name a breaker had before it was renamed (panel.ts rename), else its name. */
const first = (v: unknown) => (isObj(v) ? v.was || v.label : undefined);
/** `b` is another breaker shown with `a`: a new one may have taken the first name of a renamed one. */
const another = (seen: unknown[], a: Obj, b: Obj) => seen.some((s) => s !== a && isObj(s) && s.label === b.label && s.was === b.was);
/** `b` is `a`, renamed in another tab. */
const renamed = (seen: unknown[], a: unknown, b: unknown) => isObj(a) && isObj(b) && !!b.was && b.was === first(a) && b.label !== a.label && !another(seen, a, b);

/** `b`, found where `a` was shown: the same item changed since, or another one that took its place? */
function akin(seen: unknown[], a: unknown, b: unknown): boolean {
  if (!isObj(a) || !isObj(b)) return false;
  if (Object.values(a).some(Array.isArray)) return true; // a board, a row: its items are looked up one by one
  // what a person knows a breaker by; `was` may be gone from one side only (the household's panel has none)
  if (a.label) return (a.label === b.label && (!b.was || (!a.was && !seen.some((s) => s !== a && first(s) === b.was)))) || (first(a) === first(b) && !another(seen, a, b));
  return Object.keys(a).filter((k) => a[k] && !same(a[k], b[k])).length <= 1;
}

/**
 * Items without an id (breakers, roofs, ranges): found as they were shown, else at their place when it is surely
 * the same one. Not sure: nothing is taken off, and what was changed here is added.
 */
function byPlace(seen: unknown[], typed: unknown[], now: unknown[]): unknown[] {
  const out = [...now];
  const as = (i: number) => (same(out[i], seen[i]) ? i : out.findIndex((x) => same(x, seen[i])));
  const once = (list: unknown[], x: unknown) => list.filter((y) => same(x, y)).length === 1;
  // new items go last: one shown further on and still at its place says that none before it was taken off
  const held = (i: number) => seen.some((s, j) => j > i && same(s, out[j]) && once(seen, s) && once(out, s));
  const place = (i: number) => {
    if (renamed(seen, seen[i], out[i])) return i; // before another one that reads the same (two breakers « Prises »)
    const at = as(i);
    if (at < 0) {
      const further = out.flatMap((x, j) => (renamed(seen, seen[i], x) ? [j] : [])); // one before it was taken off too
      if (further.length === 1 && seen.filter((s) => first(s) === first(seen[i])).length === 1) return further[0];
    }
    return at >= 0 || i >= out.length || seen.some((s) => same(s, out[i])) ? at : held(i) || akin(seen, seen[i], out[i]) ? i : -1;
  };
  // as many, but one of them moved: taken off and added at once (ranges; a change that did not fit)
  const moved = typed.some((t, i) => !same(t, seen[i]) && seen.some((s) => same(s, t)));
  if (typed.length === seen.length && !moved) {
    const at = seen.map((s, i) => (same(s, typed[i]) ? null : place(i))); // before any change
    at.forEach((j, i) => {
      if (j === null) return;
      if (j >= 0) out[j] = merge(seen[i], typed[i], out[j]);
      else out.push(typed[i]);
    });
    return out;
  }
  const gone = seen.map((_, i) => i);
  const added = typed.filter((t) => {
    const k = gone.findIndex((i) => same(seen[i], t));
    if (k >= 0) gone.splice(k, 1);
    return k < 0;
  });
  for (const i of gone.reverse()) {
    const j = as(i);
    if (j >= 0) out.splice(j, 1);
  }
  return [...out, ...added];
}
