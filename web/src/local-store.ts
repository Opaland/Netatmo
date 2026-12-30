// Private notes kept on this device only (v1.4: invoices S-2.3, surfaces and works S-6.2),
// encrypted with the data key (AES-GCM, crypto.ts sealLocal) before they reach localStorage.
// Nothing is sent anywhere; another device or another passphrase does not see them.
import { openLocal, sealLocal } from './crypto';
import { NS } from './scope';
import { opensWith } from './sealed-notes';

/** Key of a note for one dataset (real data and demo never mix). */
export const noteKey = (name: string, source: string) => `${NS}:${name}:${source}`;

/** What is done to a note: an addition, a removal… applied to what the device holds at that moment. */
type Change<T> = (now: T) => T;
/** The changes this device could not write (storage full, key that cannot seal), by storage key: applied to
 * every reading until one write succeeds, or the lock. Kept here, not in the views, which forget
 * their notes as soon as another tab changes one of its own. */
const unsaved = new Map<string, Change<never>[]>();
let locks = 0;
/** On lock: what could not be written goes with the rest. */
export function forgetUnsaved() {
  unsaved.clear();
  locks++;
}
/** False while a change of this note could not be written: it lasts until locking. */
export const noteKept = (name: string, source: string) => !unsaved.has(noteKey(name, source));

/** `value` as read from the device, with the changes that could not be written there. */
export const withUnsaved = <T>(storageKey: string, value: T): T => ((unsaved.get(storageKey) ?? []) as unknown as Change<T>[]).reduce((v, f) => f(v), value);
/** After a write that carried every change so far and `change`: nothing waits any more, or this one too. */
export function settleUnsaved<T>(storageKey: string, change: Change<T>, kept: boolean) {
  if (kept) unsaved.delete(storageKey);
  else unsaved.set(storageKey, [...(unsaved.get(storageKey) ?? []), change as unknown as Change<never>]);
}

/** One write after the other: two quick changes each start from the result of the one before. */
let writing: Promise<unknown> = Promise.resolve();
/** The other tabs too: one that reads while another is sealing would write over it. A tab that keeps the lock
 * (frozen by the system) does not hold the others back for long; a browser without locks does as before. */
async function alone<T>(name: string, act: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return act();
  let begun = false;
  try {
    return await locks.request(name, { signal: AbortSignal.timeout(LOCK_WAIT) }, () => ((begun = true), act()));
  } catch (err) {
    if (begun) throw err;
    return act();
  }
}
const LOCK_WAIT = 2000;

async function read<T>(k: string, key: CryptoKey, validate: (v: unknown) => T, fallback: T): Promise<T> {
  let value = fallback;
  try {
    const raw = localStorage.getItem(k);
    if (raw) value = validate(await openLocal<unknown>(JSON.parse(raw), key));
  } catch {
    /* absent, unreadable or written with another passphrase */
  }
  return unsaved.has(k) ? validate(withUnsaved(k, value)) : value;
}

/** The decrypted note, validated, or `fallback` (absent, unreadable or written with another passphrase). */
export async function loadNote<T>(name: string, source: string, key: CryptoKey, validate: (v: unknown) => T, fallback: T): Promise<T> {
  await writing;
  return read(noteKey(name, source), key, validate, fallback);
}

/** The same once the other tabs too have ended their writing: what is about to be sent to the household. */
export async function settledNote<T>(name: string, source: string, key: CryptoKey, validate: (v: unknown) => T, fallback: T): Promise<T> {
  await writing;
  const k = noteKey(name, source);
  return alone(k, () => read(k, key, validate, fallback));
}

/**
 * Change a note: `change` is applied to what the device holds NOW, not to the list drawn (another tab may
 * have added to it since, which writing the drawn list erased). `value`: the note as it is after;
 * `kept` false when it could not be saved (key remembered by an older version without the encrypt
 * usage, private browsing, storage full): the change then lasts until locking.
 */
export function updateNote<T>(name: string, source: string, key: CryptoKey, validate: (v: unknown) => T, fallback: T, change: Change<T>, remove?: (v: T) => boolean): Promise<{ value: T; kept: boolean }> {
  const k = noteKey(name, source);
  const opened = locks;
  const run = writing.then(() =>
    alone(k, async () => {
      const value = change(await read(k, key, validate, fallback));
      const kept = await writeSealed(k, key, value, remove?.(value));
      if (kept || opened === locks) settleUnsaved(k, change, kept);
      return { value, kept };
    }),
  );
  writing = run.catch(() => undefined);
  return run;
}

/** Encrypt and save a note that is replaced whole. False when it could not be saved (as updateNote). */
export async function saveNote(name: string, source: string, key: CryptoKey, value: unknown): Promise<boolean> {
  return (await updateNote<unknown>(name, source, key, (v) => v, null, () => value, (v) => v === null)).kept;
}

/**
 * Seal `value` under `storageKey` (or remove it with `remove`). #139: never over a note this key
 * cannot open (written with another passphrase, or before a rekey not yet carried over): it is
 * kept, and the save reports false (the views then say « jusqu'au verrouillage »).
 */
export async function writeSealed(storageKey: string, key: CryptoKey, value: unknown, remove = false): Promise<boolean> {
  try {
    if (!(await opensWith(localStorage.getItem(storageKey), key))) return false;
    if (remove) localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, JSON.stringify(await sealLocal(value, key)));
    return true;
  } catch {
    return false;
  }
}
