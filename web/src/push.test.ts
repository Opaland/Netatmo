// #800: the rules of the Web Push notifications on the app's side (subscriptions written into
// the repository's secrets, this device's choice). Shared cases with the collector, which sends
// them: __fixtures__/push-cases.json, read by tests/test_push.py too (AGENTS.md §5).
import { describe, expect, it } from 'vitest';
import cases from './__fixtures__/push-cases.json';
import {
  ALERTES,
  SLOTS,
  allowedEndpoint,
  endpointId,
  freeSlot,
  generateVapid,
  keyBytes,
  parseDevicePref,
  parseQuiet,
  parseSubscription,
  quietTyped,
  slotOf,
  slotSecret,
  subscriptionJson,
  support,
  usedSlots,
  validPublicKey,
} from './push';
import { PUSH_SECRET } from './settings';

const KEYS = cases.subscriptions.valid[0].raw.keys;

describe('#800 alertes et emplacements', () => {
  it('the alerts and the number of devices are those of the collector', () => {
    expect(ALERTES.map((a) => a.code)).toEqual(cases.alertes);
    expect(SLOTS).toBe(cases.slots);
    for (const a of ALERTES) expect(a.label.length, a.code).toBeGreaterThan(3);
  });

  it('a slot is a secret the app may write, and no other name is', () => {
    for (let n = 1; n <= SLOTS; n++) {
      expect(PUSH_SECRET.test(slotSecret(n)), String(n)).toBe(true);
      expect(slotOf(slotSecret(n))).toBe(n);
    }
    for (const name of [slotSecret(0), slotSecret(SLOTS + 1), 'PUSH_SUBSCRIPTION_', 'PUSH_SUBSCRIPTION_1 ', 'XPUSH_SUBSCRIPTION_1', 'PUSH_SUBSCRIPTION_12', 'DATA_PASSPHRASE']) {
      expect(PUSH_SECRET.test(name), name).toBe(false);
      expect(slotOf(name), name).toBeNull();
    }
  });

  it('the first free slot, in order; none when every one is taken', () => {
    expect(usedSlots(['INTUIS_USERNAME', slotSecret(3), slotSecret(1), 'PUSH_SUBSCRIPTION_9'])).toEqual([1, 3]);
    expect(freeSlot([])).toBe(1);
    expect(freeSlot([slotSecret(1), slotSecret(2)])).toBe(3);
    expect(freeSlot([slotSecret(2)])).toBe(1);
    expect(freeSlot(Array.from({ length: SLOTS }, (_, i) => slotSecret(i + 1)))).toBeNull();
  });
});

describe('#800 abonnement d’un appareil', () => {
  it.each(cases.endpoints.allowed)('a known push service is accepted: %s', (url) => {
    expect(allowedEndpoint(url)).toBe(true);
  });

  it.each([...cases.endpoints.refused, `https://fcm.googleapis.com/${'a'.repeat(2000)}`, null, 12, {}])('any other address is refused: %s', (url) => {
    expect(allowedEndpoint(url)).toBe(false);
  });

  it.each(cases.subscriptions.valid)('read: $what', (c) => {
    const got = parseSubscription(c.raw);
    expect(got).not.toBeNull();
    expect(got!.endpoint).toBe(c.raw.endpoint);
    expect(got!.keys).toEqual(c.raw.keys);
    expect(got!.vapid).toBe(c.raw.vapid);
    expect(got!.alertes).toEqual(c.alertes);
    // what is sealed is read back the same, by the app and by the collector
    expect(parseSubscription(JSON.parse(subscriptionJson(got!)))).toEqual(got);
  });

  it.each(cases.subscriptions.invalid)('refused: $what', (c) => {
    expect(parseSubscription(c.raw)).toBeNull();
  });

  it('the JSON sealed holds the address, the keys and the alerts, and nothing else', () => {
    const raw = { ...cases.subscriptions.valid[0].raw, expirationTime: null, autre: 'x' };
    const json = JSON.parse(subscriptionJson(parseSubscription(raw)!)) as Record<string, unknown>;
    expect(Object.keys(json).sort()).toEqual(['alertes', 'endpoint', 'keys', 'vapid']);
    expect(Object.keys(json.keys as object).sort()).toEqual(['auth', 'p256dh']);
  });

  it('a public key is 65 bytes of an uncompressed point', () => {
    expect(validPublicKey(KEYS.p256dh)).toBe(true);
    expect(keyBytes(KEYS.p256dh)).toHaveLength(65);
    for (const bad of ['', 'abc', KEYS.auth, `A${KEYS.p256dh.slice(1)}`, `${KEYS.p256dh}=`, KEYS.p256dh.replace('_', '/'), null, 12]) expect(validPublicKey(bad), String(bad)).toBe(false);
  });
});

describe('#800 choix gardé sur l’appareil', () => {
  it('reads what it wrote, and nothing else', () => {
    expect(parseDevicePref({ slot: 2, alertes: ['jour', 'collecte'], id: 'a1b2c3d4e5f60718' })).toEqual({ slot: 2, alertes: ['collecte', 'jour'], id: 'a1b2c3d4e5f60718' });
    expect(parseDevicePref({ slot: 2, alertes: [], id: 'a1b2c3d4e5f60718' })?.alertes).toEqual([]);
    for (const bad of [null, [], 'x', { slot: 0, alertes: [], id: 'a1b2c3d4e5f60718' }, { slot: SLOTS + 1, alertes: [], id: 'a1b2c3d4e5f60718' }, { slot: 1.5, alertes: [], id: 'a1b2c3d4e5f60718' }, { slot: 1, alertes: 'jour', id: 'a1b2c3d4e5f60718' }, { slot: 1, alertes: [], id: 'https://fcm.googleapis.com/x' }, { slot: 1, alertes: [] }])
      expect(parseDevicePref(bad), JSON.stringify(bad)).toBeNull();
  });

  it('the mark of an address is a short hash, never the address', async () => {
    const id = await endpointId(cases.endpoints.allowed[0]);
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(await endpointId(cases.endpoints.allowed[0])).toBe(id);
    expect(await endpointId(cases.endpoints.allowed[1])).not.toBe(id);
  });
});

describe('#1199 plage calme', () => {
  const raw = cases.subscriptions.valid[0].raw;

  it.each(cases.quiet.valid)('read, sealed and read back: %j', (calme) => {
    expect(parseQuiet(calme)).toEqual(calme);
    const sub = parseSubscription({ ...raw, calme })!;
    expect(sub.calme).toEqual(calme);
    expect(JSON.parse(subscriptionJson(sub)).calme).toEqual(calme);
    expect(parseDevicePref({ slot: 1, alertes: [], id: '0'.repeat(16), calme })?.calme).toEqual(calme);
  });

  it.each(cases.quiet.none.map((calme) => ({ calme })))('no range, and the subscription stays valid: %j', ({ calme }) => {
    expect(parseQuiet(calme)).toBeNull();
    expect(parseSubscription({ ...raw, calme })).toEqual(parseSubscription(raw));
    expect(parseDevicePref({ slot: 1, alertes: [], id: '0'.repeat(16), calme })).toEqual({ slot: 1, alertes: [], id: '0'.repeat(16) });
  });

  it('none by default: a subscription and a choice made before it are read, without a range', () => {
    expect(parseSubscription(raw)).not.toBeNull();
    expect(parseSubscription(raw)).not.toHaveProperty('calme');
    expect(parseDevicePref({ slot: 1, alertes: [], id: '0'.repeat(16) })).not.toHaveProperty('calme');
  });

  it('the form: two empty fields are no range; one alone, two equal or a half-typed one is told', () => {
    expect(quietTyped(NaN, NaN)).toBeNull();
    expect(quietTyped(1320, 480)).toEqual({ from: 1320, to: 480 });
    for (const [from, to] of [[1320, NaN], [NaN, 480], [480, 480], [-1, NaN], [-1, -1]]) expect(quietTyped(from, to), `${from} ${to}`).toMatch(/Plage calme/);
  });
});

describe('#800 ce que l’appareil sait faire', () => {
  const ok = { secure: true, worker: true, push: true, notification: true, ios: false, standalone: false, permission: 'default' };
  it('an iPhone outside its installed app is told to install it first', () => {
    expect(support(ok)).toBe('ok');
    expect(support({ ...ok, ios: true, standalone: false, push: false, notification: false })).toBe('ios-installer');
    expect(support({ ...ok, ios: true, standalone: true })).toBe('ok');
    // installed and still without push: an iOS before 16.4
    expect(support({ ...ok, ios: true, standalone: true, push: false })).toBe('absent');
  });
  it('says why elsewhere: no https, no worker, no push, refused', () => {
    expect(support({ ...ok, secure: false })).toBe('non-securise');
    expect(support({ ...ok, worker: false })).toBe('absent');
    expect(support({ ...ok, push: false })).toBe('absent');
    expect(support({ ...ok, notification: false })).toBe('absent');
    expect(support({ ...ok, permission: 'denied' })).toBe('refuse');
    expect(support({ ...ok, permission: 'granted' })).toBe('ok');
  });
});

describe('#800 clés VAPID faites dans le navigateur', () => {
  it('a P-256 pair: the public point for the browsers, the private scalar for the secret', async () => {
    const pair = await generateVapid();
    expect(validPublicKey(pair.publicKey)).toBe(true);
    expect(keyBytes(pair.privateKey)).toHaveLength(32);
    expect(pair.privateKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const other = await generateVapid();
    expect(other.privateKey).not.toBe(pair.privateKey);
    // the private scalar gives back that public point (what the collector derives from the secret)
    const jwk = { kty: 'EC', crv: 'P-256', d: pair.privateKey, x: b64(keyBytes(pair.publicKey)!.slice(1, 33)), y: b64(keyBytes(pair.publicKey)!.slice(33)) };
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
    expect(((await crypto.subtle.exportKey('jwk', key)) as JsonWebKey).d).toBe(pair.privateKey);
  });
});

function b64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ------------------------------------------------------------------ activation, with fakes
import { type DevicePref, type PushDeps, activate, deactivate, deviceStatus, settledWithin } from './push';

const ENDPOINT = cases.endpoints.allowed[0];

function fakes(o: { permission?: string; names?: string[]; endpoint?: string; noWorker?: boolean; sealFails?: boolean; existing?: boolean } = {}) {
  const log: string[] = [];
  const sealed = new Map<string, string>();
  const removed: string[] = [];
  let pref: DevicePref | null = null;
  let live: { endpoint: string; key: string } | null = o.existing ? { endpoint: 'https://fcm.googleapis.com/fcm/send/ancien', key: 'ancienne' } : null;
  const subscription = () =>
    live && {
      toJSON: () => ({ endpoint: live!.endpoint, expirationTime: null, keys: KEYS }),
      unsubscribe: async () => {
        log.push('unsubscribe');
        live = null;
        return true;
      },
    };
  const deps: PushDeps = {
    permission: async () => (log.push('permission'), o.permission ?? 'granted'),
    registration: async () =>
      o.noWorker
        ? null
        : {
            pushManager: {
              getSubscription: async () => subscription(),
              subscribe: async (opt) => {
                log.push('subscribe');
                expect(opt.userVisibleOnly).toBe(true);
                live = { endpoint: o.endpoint ?? ENDPOINT, key: b64(new Uint8Array(opt.applicationServerKey)) };
                return subscription()!;
              },
            },
          },
    secretNames: async () => (log.push('names'), new Set(o.names ?? [])),
    seal: async (name, value) => {
      log.push(`seal ${name}`);
      if (o.sealFails) throw new Error('GitHub : droits insuffisants');
      sealed.set(name, value);
    },
    remove: async (name) => void removed.push(name),
    remember: (p) => (pref = p),
  };
  return { deps, log, sealed, removed, pref: () => pref, live: () => live };
}

describe('#800 activer les notifications sur cet appareil', () => {
  it('asks the permission first, subscribes with a new key, seals both into the first free slot', async () => {
    const f = fakes({ names: ['INTUIS_USERNAME', slotSecret(1)] });
    const done = await activate(f.deps, ['jour', 'collecte'], null);
    expect(done).toEqual({ ok: true, slot: 2 });
    expect(f.log).toEqual(['permission', 'names', 'subscribe', 'seal PUSH_SUBSCRIPTION_2']);
    const sealed = parseSubscription(JSON.parse(f.sealed.get(slotSecret(2))!))!;
    expect(sealed).toMatchObject({ endpoint: ENDPOINT, keys: KEYS, alertes: ['collecte', 'jour'] });
    // the private key sealed is the one of the public key given to the push service
    const pub = keyBytes(f.live()!.key)!;
    const jwk = { kty: 'EC', crv: 'P-256', d: sealed.vapid, x: b64(pub.slice(1, 33)), y: b64(pub.slice(33)) };
    await expect(crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])).resolves.toBeDefined();
    // the device remembers its slot, its choice and a mark: neither the address nor a key
    expect(f.pref()).toEqual({ slot: 2, alertes: ['collecte', 'jour'], id: await endpointId(ENDPOINT) });
    expect(JSON.stringify(f.pref())).not.toContain('fcm');
  });

  it('a device already subscribed keeps its slot, and its old subscription is ended', async () => {
    const f = fakes({ names: [slotSecret(1), slotSecret(4)], existing: true });
    const done = await activate(f.deps, [], { slot: 4, alertes: ['jour'], id: '0'.repeat(16) });
    expect(done).toEqual({ ok: true, slot: 4 });
    expect(f.log).toEqual(['permission', 'names', 'unsubscribe', 'subscribe', 'seal PUSH_SUBSCRIPTION_4']);
    expect(parseSubscription(JSON.parse(f.sealed.get(slotSecret(4))!))!.alertes).toEqual([]);
  });

  it('#1199: the quiet range is sealed with the subscription and remembered here; none unless given', async () => {
    const f = fakes();
    await activate(f.deps, ['jour'], null, { from: 1320, to: 480 });
    expect(parseSubscription(JSON.parse(f.sealed.get(slotSecret(1))!))!.calme).toEqual({ from: 1320, to: 480 });
    expect(f.pref()?.calme).toEqual({ from: 1320, to: 480 });
    const none = fakes();
    await activate(none.deps, ['jour'], null);
    expect(JSON.parse(none.sealed.get(slotSecret(1))!)).not.toHaveProperty('calme');
    expect(none.pref()).not.toHaveProperty('calme');
  });

  it('refused by the reader: nothing is asked of GitHub, nothing is subscribed', async () => {
    for (const permission of ['denied', 'default']) {
      const f = fakes({ permission });
      const done = await activate(f.deps, ['jour'], null);
      expect(done.ok).toBe(false);
      expect(f.log).toEqual(['permission']);
      expect(f.pref()).toBeNull();
    }
  });

  it('every slot taken: says so before subscribing', async () => {
    const f = fakes({ names: Array.from({ length: SLOTS }, (_, i) => slotSecret(i + 1)) });
    const done = await activate(f.deps, ['jour'], null);
    expect(done).toMatchObject({ ok: false });
    expect((done as { why: string }).why).toMatch(/6 appareils/);
    expect(f.log).toEqual(['permission', 'names']);
  });

  it('no service worker: says so', async () => {
    const f = fakes({ noWorker: true });
    expect(await activate(f.deps, ['jour'], null)).toMatchObject({ ok: false });
    expect(f.log).not.toContain('subscribe');
  });

  it('a push service the collection does not know: unsubscribed, nothing sealed', async () => {
    const f = fakes({ endpoint: 'https://push.exemple.org/abc' });
    const done = await activate(f.deps, ['jour'], null);
    expect(done).toMatchObject({ ok: false });
    expect((done as { why: string }).why).not.toContain('exemple.org');
    expect(f.log).toEqual(['permission', 'names', 'subscribe', 'unsubscribe']);
    expect(f.sealed.size).toBe(0);
    expect(f.pref()).toBeNull();
  });

  it('GitHub refuses the secret: the subscription is ended, the error is told, nothing is remembered', async () => {
    const f = fakes({ sealFails: true });
    await expect(activate(f.deps, ['jour'], null)).rejects.toThrow(/droits insuffisants/);
    expect(f.log.at(-1)).toBe('unsubscribe');
    expect(f.live()).toBeNull();
    expect(f.pref()).toBeNull();
  });
});

describe('#800 désactiver, et savoir où en est l’appareil', () => {
  it('ends the subscription, removes the slot and forgets it', async () => {
    const f = fakes({ existing: true });
    expect(await deactivate(f.deps, { slot: 3, alertes: [], id: '0'.repeat(16) }, true)).toBe(true);
    expect(f.log).toContain('unsubscribe');
    expect(f.removed).toEqual([slotSecret(3)]);
    expect(f.pref()).toBeNull();
  });

  it('without a token the subscription is ended all the same; the slot stays for the owner to remove', async () => {
    const f = fakes({ existing: true });
    expect(await deactivate(f.deps, { slot: 3, alertes: [], id: '0'.repeat(16) }, false)).toBe(false);
    expect(f.live()).toBeNull();
    expect(f.removed).toEqual([]);
    expect(f.pref()).toBeNull();
  });

  it('active when the browser still holds the subscription it sealed; to renew otherwise', async () => {
    const id = await endpointId(ENDPOINT);
    const pref = { slot: 1, alertes: [], id } as DevicePref;
    expect(await deviceStatus(null, null)).toBe('inactive');
    expect(await deviceStatus(pref, ENDPOINT)).toBe('active');
    expect(await deviceStatus(pref, null)).toBe('a-refaire'); // « Recharger l'application », data cleared
    expect(await deviceStatus(pref, cases.endpoints.allowed[1])).toBe('a-refaire'); // renewed by the browser
    expect(await deviceStatus(null, ENDPOINT)).toBe('inactive');
  });

  it('a browser that never answers does not hold the page; an answer in time is kept, a failure too', async () => {
    expect(await settledWithin(new Promise<string>(() => {}), 5)).toBeNull();
    expect(await settledWithin(Promise.resolve('abonnement'), 1000)).toBe('abonnement');
    await expect(settledWithin(Promise.reject(new Error('refus')), 1000)).rejects.toThrow('refus');
  });
});
