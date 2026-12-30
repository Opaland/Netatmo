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

/** Items without an id (breakers, roofs, ranges): found as they were shown, else at their place. */
function byPlace(seen: unknown[], typed: unknown[], now: unknown[]): unknown[] {
  const out = [...now];
  const place = (i: number) => {
    if (same(out[i], seen[i])) return i;
    const at = out.findIndex((x) => same(x, seen[i]));
    // changed in the other tab, unless it is another of the items shown (this one was taken off)
    return at >= 0 ? at : i < out.length && !seen.some((s) => same(s, out[i])) ? i : -1;
  };
  if (typed.length === seen.length) {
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
    const j = place(i);
    if (j >= 0) out.splice(j, 1);
  }
  return [...out, ...added];
}
