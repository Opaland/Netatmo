// #800: Web Push notifications of the collection's alerts, on the app's side. Pure rules and the
// key pair; the card is views/push.ts, the worker's part public/sw-push.js. Lazy: never in the
// first screen (AGENTS.md §8).
//
// - A device is a browser's push subscription: its address at the push service of its browser
//   (Apple, Google, Mozilla, Microsoft) and two keys. It is sealed into one of SLOTS repository
//   secrets (a secret cannot be read back, so a device could not add itself to a shared list),
//   with the alerts chosen on that device. The collector reads the slots and sends
//   (collector/push.py); the two sides are held in agreement by __fixtures__/push-cases.json.
// - Each subscription has its own VAPID key pair, made here when the device subscribes: the
//   public point goes to the browser's push service, the private scalar is sealed in the same
//   secret as the subscription and kept nowhere else (not on this device either). No key is
//   shared between devices, nothing has to be read back, and the app writes no repository
//   variable (#497).

import type { HcRange } from './offpeak';

/** Alerts of the collection, in the order of its « Alerte … » steps (collect.yml). */
export const ALERTES = [
  { code: 'collecte', label: 'Collecte en échec', sub: 'la collecte de la nuit n’a pas abouti' },
  { code: 'jeton', label: 'Jeton à renouveler', sub: 'refusé, ou expire dans les 30 jours' },
  { code: 'ia', label: 'IA bloquée', sub: 'plafond de dépense ou rafale d’appels' },
  { code: 'froid', label: 'Froid prolongé', sub: 'une pièce suivie sous son seuil' },
  { code: 'jour', label: 'Jour inhabituel', sub: 'le chauffage s’écarte de la météo' },
  { code: 'veille', label: 'Veille en hausse', sub: 'plusieurs nuits au-dessus de l’habitude' },
  { code: 'appareil', label: 'Appareil injoignable ou pile faible', sub: 'si cette alerte est activée dans le dépôt' },
] as const;
export type Alerte = (typeof ALERTES)[number]['code'];
const CODES: readonly string[] = ALERTES.map((a) => a.code);

/** Devices a household can subscribe: PUSH_SUBSCRIPTION_1 … PUSH_SUBSCRIPTION_6. */
export const SLOTS = 6;
export const slotSecret = (n: number) => `PUSH_SUBSCRIPTION_${n}`;

/** The slot a secret's name stands for; null for any other name. */
export function slotOf(name: string): number | null {
  const m = /^PUSH_SUBSCRIPTION_([1-9])$/.exec(name);
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= SLOTS ? n : null;
}
export const usedSlots = (names: Iterable<string>): number[] =>
  [...names]
    .map(slotOf)
    .filter((n): n is number => n !== null)
    .sort((a, b) => a - b);
export function freeSlot(names: Iterable<string>): number | null {
  const used = new Set(usedSlots(names));
  for (let n = 1; n <= SLOTS; n++) if (!used.has(n)) return n;
  return null;
}

// The push services of the browsers: same list as the collector, which posts to no other host.
const HOSTS = ['fcm.googleapis.com', 'updates.push.services.mozilla.com'];
const HOST_SUFFIXES = ['.push.apple.com', '.notify.windows.com', '.push.services.mozilla.com'];
const MAX_ENDPOINT = 2000;

/** An https address at a known push service: a lower-case host, no port, no user, a path of
 *  printable ASCII (the same expression as the collector's). */
export function allowedEndpoint(url: unknown): url is string {
  if (typeof url !== 'string' || url.length > MAX_ENDPOINT) return false;
  const host = /^https:\/\/([a-z0-9.-]+)\/[\x21-\x7e]*$/.exec(url)?.[1];
  return !!host && (HOSTS.includes(host) || HOST_SUFFIXES.some((s) => host.endsWith(s) && host.length > s.length));
}

/** The bytes of a base64url text (no padding, no other alphabet); null otherwise. */
export function keyBytes(text: unknown): Uint8Array | null {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) return null;
  try {
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}
const toB64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A P-256 public key as the browsers exchange it: 65 bytes, uncompressed (0x04). */
export function validPublicKey(text: unknown): text is string {
  const b = keyBytes(text);
  return !!b && b.length === 65 && b[0] === 4;
}

export interface PushSub {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  /** The private scalar of this subscription's VAPID pair (32 bytes, base64url). */
  vapid: string;
  alertes: Alerte[];
  /** #1199: the quiet range of this device; absent: none (every subscription made before it). */
  calme?: HcRange;
}

const DAY = 24 * 60;
const minute = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < DAY;
/** #1199: a quiet range, in minutes of the device's day (it may pass midnight); null when there is
 *  none or it cannot be read: the alert then arrives with its sound, never lost. */
export function parseQuiet(raw: unknown): HcRange | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const from = Object.hasOwn(o, 'from') ? o.from : undefined;
  const to = Object.hasOwn(o, 'to') ? o.to : undefined;
  return minute(from) && minute(to) && from !== to ? { from, to } : null;
}
/** The two fields of the form (minutes, NaN when empty): both empty, no range; a text says what is wrong. */
export function quietTyped(from: number, to: number): HcRange | null | string {
  if (Number.isNaN(from) && Number.isNaN(to)) return null;
  return parseQuiet({ from, to }) ?? 'Plage calme : donnez une heure de début et une heure de fin différentes, ou laissez les deux vides.';
}
const quietPart = (raw: unknown): { calme?: HcRange } => {
  const calme = parseQuiet(raw);
  return calme ? { calme } : {};
};

const chosenAlerts = (raw: unknown): Alerte[] | null => {
  if (raw === undefined || raw === null) return ALERTES.map((a) => a.code);
  if (!Array.isArray(raw)) return null;
  return ALERTES.map((a) => a.code).filter((c) => raw.includes(c));
};

/** A browser's subscription (PushSubscription.toJSON(), with its VAPID private key and the
 *  alerts chosen); null when it could not be sent to: unknown push service, keys of the wrong size. */
export function parseSubscription(raw: unknown): PushSub | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const endpoint = Object.hasOwn(o, 'endpoint') ? o.endpoint : undefined;
  const keys = Object.hasOwn(o, 'keys') ? o.keys : undefined;
  if (!allowedEndpoint(endpoint) || typeof keys !== 'object' || keys === null) return null;
  const k = keys as Record<string, unknown>;
  const p256dh = Object.hasOwn(k, 'p256dh') ? k.p256dh : undefined;
  const auth = Object.hasOwn(k, 'auth') ? k.auth : undefined;
  if (!validPublicKey(p256dh) || typeof auth !== 'string' || keyBytes(auth)?.length !== 16) return null;
  const vapid = Object.hasOwn(o, 'vapid') ? o.vapid : undefined;
  if (typeof vapid !== 'string' || keyBytes(vapid)?.length !== 32) return null;
  const alertes = chosenAlerts(Object.hasOwn(o, 'alertes') ? o.alertes : undefined);
  return alertes ? { endpoint, keys: { p256dh, auth }, vapid, alertes, ...quietPart(Object.hasOwn(o, 'calme') ? o.calme : undefined) } : null;
}

/** What is sealed into the slot's secret, and what the collector reads. */
export const subscriptionJson = (s: PushSub) => JSON.stringify({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, vapid: s.vapid, alertes: s.alertes, ...quietPart(s.calme) });

/** What this device remembers (localStorage): its slot, its choice, a mark of its subscription. */
export interface DevicePref {
  slot: number;
  alertes: Alerte[];
  /** First 16 hex digits of SHA-256 of the address: tells a changed subscription, never the address. */
  id: string;
  calme?: HcRange;
}
export function parseDevicePref(raw: unknown): DevicePref | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const slot = Object.hasOwn(o, 'slot') ? o.slot : undefined;
  const id = Object.hasOwn(o, 'id') ? o.id : undefined;
  const list = Object.hasOwn(o, 'alertes') ? o.alertes : undefined;
  if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 1 || slot > SLOTS) return null;
  if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id) || !Array.isArray(list)) return null;
  return { slot, alertes: CODES.filter((c) => list.includes(c)) as Alerte[], id, ...quietPart(Object.hasOwn(o, 'calme') ? o.calme : undefined) };
}
export async function endpointId(endpoint: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)));
  return Array.from(hash.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

export type Support = 'ok' | 'ios-installer' | 'non-securise' | 'absent' | 'refuse';
/** Whether this browser can receive notifications, and what to say when it cannot. On an iPhone
 *  or an iPad, only the app installed on the home screen can (iOS 16.4 and later). */
export function support(o: { secure: boolean; worker: boolean; push: boolean; notification: boolean; ios: boolean; standalone: boolean; permission: string }): Support {
  if (!o.secure) return 'non-securise';
  if (o.ios && !o.standalone) return 'ios-installer';
  if (!o.worker || !o.push || !o.notification) return 'absent';
  return o.permission === 'denied' ? 'refuse' : 'ok';
}

/** A VAPID pair (ECDSA P-256) for one subscription, made by WebCrypto: the public point (65
 *  bytes) and the private scalar (32 bytes), both base64url. The private one is sealed at once
 *  by the caller, with the subscription. */
export async function generateVapid(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicKey = toB64url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  if (!jwk.d || !validPublicKey(publicKey)) throw new Error('Ce navigateur n’a pas su créer la paire de clés.');
  return { publicKey, privateKey: jwk.d };
}

// ------------------------------------------------------------------ activation
/** What activation needs from the browser and from GitHub (fakes in push.test.ts). */
export interface PushDeps {
  /** Notification.requestPermission(): called first, in the click itself (Safari requires it). */
  permission(): Promise<string>;
  /** The app's service worker registration; null when there is none. */
  registration(): Promise<PushRegistration | null>;
  /** Names of the repository's secrets (values are never readable). */
  secretNames(): Promise<Set<string>>;
  seal(name: string, value: string): Promise<void>;
  remove(name: string): Promise<unknown>;
  remember(pref: DevicePref | null): void;
}
interface LiveSubscription {
  toJSON(): unknown;
  unsubscribe(): Promise<boolean>;
}
export interface PushRegistration {
  pushManager: {
    getSubscription(): Promise<LiveSubscription | null>;
    subscribe(options: { userVisibleOnly: boolean; applicationServerKey: ArrayBuffer }): Promise<LiveSubscription>;
  };
}

export type Activation = { ok: true; slot: number } | { ok: false; why: string };

/**
 * Subscribe this device and seal its subscription into its slot. Also how a choice of alerts or a
 * quiet range is changed: the private key is kept nowhere, so a new subscription and a new pair are made.
 * A failure after the subscription ends it again: nothing half-done is left. Rejects with
 * GitHub's message when a call is refused.
 */
export async function activate(deps: PushDeps, alertes: readonly string[], pref: DevicePref | null, calme: HcRange | null = null): Promise<Activation> {
  const permission = await deps.permission();
  if (permission !== 'granted')
    return { ok: false, why: permission === 'denied' ? 'Notifications refusées pour ce site : autorisez-les dans les réglages du navigateur (ou de l’appli installée), puis réessayez.' : 'Autorisation non donnée : rien n’est activé.' };
  const names = await deps.secretNames();
  const slot = pref?.slot ?? freeSlot(names);
  if (slot === null) return { ok: false, why: `${SLOTS} appareils sont déjà abonnés : retirez-en un ci-dessous avant d’en ajouter un autre.` };
  const reg = await deps.registration();
  if (!reg) return { ok: false, why: 'L’application n’est pas encore prête sur cet appareil (son service worker manque) : rechargez la page, puis réessayez.' };
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const pair = await generateVapid();
  const live = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pair.publicKey)!.buffer as ArrayBuffer });
  const json = live.toJSON() as Record<string, unknown> | null;
  const sub = parseSubscription({ endpoint: json?.endpoint, keys: json?.keys, vapid: pair.privateKey, alertes: [...alertes], calme });
  if (!sub) {
    await live.unsubscribe().catch(() => false);
    return { ok: false, why: 'Ce navigateur passe par un service de notification que la collecte ne connaît pas (Apple, Google, Mozilla et Microsoft sont reconnus) : rien n’est activé.' };
  }
  try {
    await deps.seal(slotSecret(slot), subscriptionJson(sub));
  } catch (err) {
    await live.unsubscribe().catch(() => false);
    throw err;
  }
  deps.remember({ slot, alertes: sub.alertes, id: await endpointId(sub.endpoint), ...quietPart(sub.calme) });
  return { ok: true, slot };
}

/** End this device's subscription; with a token, free its slot too. Says whether the slot was freed. */
export async function deactivate(deps: PushDeps, pref: DevicePref, canWrite: boolean): Promise<boolean> {
  const reg = await deps.registration();
  await (await reg?.pushManager.getSubscription())?.unsubscribe();
  if (canWrite) await deps.remove(slotSecret(pref.slot));
  deps.remember(null);
  return canWrite;
}

/** What `asked` gives, or null once `ms` have passed without an answer; its failure is passed on. */
export function settledWithin<T>(asked: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(null), ms);
    asked.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

export type DeviceStatus = 'inactive' | 'active' | 'a-refaire';
/** Where this device stands: `endpoint` is the address of the subscription its browser holds now. */
export async function deviceStatus(pref: DevicePref | null, endpoint: string | null): Promise<DeviceStatus> {
  if (!pref) return 'inactive';
  return endpoint !== null && (await endpointId(endpoint)) === pref.id ? 'active' : 'a-refaire';
}
