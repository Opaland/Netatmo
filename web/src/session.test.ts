import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LOCK_MINUTES, IdleLock, LOCK_CHOICES, REMEMBER_DAYS, clearLockNotice, freshKey, idleSince, lockMinutes, lockNotice, markIdleLock, storedActivity } from './session';

const DAY = 86_400_000;
const key = { type: 'secret' } as unknown as CryptoKey;

describe('remembered key (S-8.11)', () => {
  it('lasts 30 days at most', () => {
    const now = Date.UTC(2026, 10, 9);
    expect(REMEMBER_DAYS).toBe(30);
    expect(freshKey({ key, at: now - 29 * DAY }, now)).toBe(key);
    expect(freshKey({ key, at: now - 31 * DAY }, now)).toBeNull();
    expect(freshKey({ key, at: now + DAY }, now)).toBeNull(); // clock moved back
  });

  it('forgets a key remembered without a date (v1.2)', () => {
    expect(freshKey(key, Date.now())).toBeNull();
    expect(freshKey(undefined)).toBeNull();
  });
});

describe('inactivity lock (S-8.11)', () => {
  let store: Map<string, string>;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 10, 9, 12));
    store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const target = () => {
    const t = new EventTarget();
    return t;
  };

  it('locks after 15 minutes without interaction, not before', () => {
    const onLock = vi.fn();
    const t = target();
    const idle = new IdleLock(onLock, () => Date.now(), t);
    idle.start(15);
    vi.advanceTimersByTime(14 * 60_000);
    t.dispatchEvent(new Event('keydown')); // activity restarts the countdown
    vi.advanceTimersByTime(14 * 60_000);
    expect(onLock).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_001);
    expect(onLock).toHaveBeenCalledTimes(1);
    // Once locked, it no longer listens.
    t.dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(60 * 60_000);
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it('can be set to 5 or 60 minutes, or never on this device', () => {
    const onLock = vi.fn();
    const idle = new IdleLock(onLock, () => Date.now(), target());
    idle.start(60);
    vi.advanceTimersByTime(59 * 60_000);
    idle.configure(0);
    vi.advanceTimersByTime(24 * 60 * 60_000);
    expect(onLock).not.toHaveBeenCalled();
    idle.configure(5);
    vi.advanceTimersByTime(5 * 60_000 + 1);
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  // #841: a delay that is not one of the menu's falls back to the default, it never disables the
  // lock without a word (only 0 does, and the menu says it) nor overflows setTimeout.
  const BAD = [null, 'abc', -5, 1e12, Number.NaN, Infinity, 7, '15', undefined, {}] as unknown as number[];
  it('#841 : un délai hors du menu retombe sur 15 min, jamais sur « jamais »', () => {
    expect(DEFAULT_LOCK_MINUTES).toBe(15);
    for (const m of LOCK_CHOICES) expect(lockMinutes(m)).toBe(m);
    for (const m of BAD) expect(lockMinutes(m), String(m)).toBe(DEFAULT_LOCK_MINUTES);
  });
  for (const bad of BAD) {
    it(`#841 : IdleLock verrouille après 15 min avec le délai ${String(bad)}`, () => {
      const onLock = vi.fn();
      const idle = new IdleLock(onLock, () => Date.now(), target());
      idle.start(bad);
      vi.advanceTimersByTime(15 * 60_000 - 1);
      expect(onLock).not.toHaveBeenCalled();
      vi.advanceTimersByTime(2);
      expect(onLock).toHaveBeenCalledTimes(1);
      // configure() too, before and after start()
      const onLock2 = vi.fn();
      const other = new IdleLock(onLock2, () => Date.now(), target());
      other.configure(bad);
      other.start(60);
      other.configure(bad);
      vi.advanceTimersByTime(15 * 60_000 + 1);
      expect(onLock2).toHaveBeenCalledTimes(1);
    });
  }
  it('#841 : idleSince compte 15 min pour un délai relu invalide', () => {
    const idle = new IdleLock(() => {}, () => Date.now(), target());
    idle.start(15);
    idle.stop();
    vi.advanceTimersByTime(16 * 60_000);
    for (const bad of BAD) expect(idleSince(bad), String(bad)).toBe(true);
  });

  it('remembers the last interaction, so closing the tab does not reset the timer', () => {
    const idle = new IdleLock(() => {}, () => Date.now(), target());
    idle.start(15);
    idle.stop();
    vi.advanceTimersByTime(10 * 60_000);
    expect(idleSince(15)).toBe(false);
    vi.advanceTimersByTime(6 * 60_000);
    expect(idleSince(15)).toBe(true);
    expect(idleSince(0)).toBe(false); // never
    expect(idleSince(60)).toBe(false);
  });

  it('le délai choisi dans un autre onglet vaut ici, sans compter comme une activité', () => {
    const onLock = vi.fn();
    const idle = new IdleLock(onLock, () => Date.now(), target());
    idle.start(15);
    vi.advanceTimersByTime(4 * 60_000);
    idle.follow(5);
    vi.advanceTimersByTime(59_000);
    expect(onLock).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2_000);
    expect(onLock).toHaveBeenCalledTimes(1);
    idle.start(15);
    idle.follow(0); // « jamais »
    vi.advanceTimersByTime(24 * 3_600_000);
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it('#334 : une interaction dans un autre onglet garde ouvert l’onglet laissé seul', () => {
    const onLockA = vi.fn();
    const a = new IdleLock(onLockA, () => Date.now(), target()); // left alone
    const tb = target();
    const b = new IdleLock(() => {}, () => Date.now(), tb); // in use
    a.start(15);
    b.start(15);
    for (let i = 0; i < 40; i++) {
      vi.advanceTimersByTime(60_000);
      tb.dispatchEvent(new Event('pointerdown'));
    }
    expect(onLockA).not.toHaveBeenCalled();
    b.stop();
    vi.advanceTimersByTime(15 * 60_000 + 1);
    expect(onLockA).toHaveBeenCalledTimes(1); // no tab used for 15 min: locked
  });

  it('#334 : la dernière interaction est enregistrée quand la page passe en arrière-plan (rechargement)', () => {
    const idle = new IdleLock(() => {}, () => Date.now(), target());
    idle.start(15);
    const first = storedActivity();
    vi.advanceTimersByTime(10_000);
    idle.touch(); // within 30 s: not saved yet
    expect(storedActivity()).toBe(first);
    idle.flush();
    expect(storedActivity()).toBe(Date.now());
    // never moved back by a tab whose last interaction is older
    store.set('intuis-history:activity', String(Date.now() + 5_000));
    idle.flush();
    expect(storedActivity()).toBe(Date.now() + 5_000);
  });

  it('#334 : l’écran de verrouillage dit pourquoi, jusqu’au prochain déverrouillage', () => {
    expect(lockNotice()).toBe('');
    markIdleLock(15);
    expect(lockNotice()).toMatch(/^Verrouillé après 15 min sans activité/);
    expect(lockNotice()).toMatch(/données sont intactes/);
    markIdleLock(60);
    expect(lockNotice()).toMatch(/^Verrouillé après 1 h sans activité/);
    clearLockNotice();
    expect(lockNotice()).toBe('');
  });
});
