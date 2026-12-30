// #359: fixed-seed fuzz of the entry points that read data the app did not just write:
// preferences read back from localStorage, the private notes (encrypted), the invoice typed by
// hand, the addresses (routes, invitation) and the CSV cells. Each gate is tried on CASES
// generated values biased towards the real shapes (known keys, valid days) and the unexpected
// ones (`__proto__`, NaN, 1e308, 5 000 characters, half a UTF-16 pair, 2026-02-30, crossed
// types). A failure prints the seed and the case number: `fuzzCase(SEED, n)` replays it.
//
// Model: Mousse de Poche, tests/unit/fuzz.test.ts (S282), itself from ÉtapeForge.
// Every invariant was seen red by removing its guard (CSV FORMULA regex, the real-day check of
// validInvoice, Object.hasOwn in parseRoute and parseStopped, the days check of the cold draft).
import { MAX_BOARDS, MAX_BREAKERS, MAX_ROWS, RATINGS, USES, breakersOf, cutRooms, panelJson, parsePanel } from './panel';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COLD_DAYS, COLD_MAX_ROOMS, parseColdConfig, parseColdDraft } from './cold';
import { parseTempoCsv, parseTrveCsv } from './analysis';
import { parseAuditReport } from './audit-report';
import auditFixture from './__fixtures__/audit-report.json';
import { ARGON2_MAX, ARGON2_MIN, BadEnvelope, checkEnvelope, checkKeyInfo, decryptEnvelope } from './crypto';
import { textCell, untextCell } from './csv';
import { parseEvInput } from './ev';
import { parseHaLinks } from './ha';
import { parseHeatPumpInputs } from './heatpump';
import { HW_FIELDS, parseHotWaterInputs } from './hotwater';
import { iaBudgetLine, iaBudgetState, loadVotes } from './insight';
import { insightTargets, linkSplitter } from './insight-links';
import { renderMarkdown } from './markdown';
import { INSTALL_HASH, inviteUrl } from './invite';
import { validInvoice } from './invoice';
import { loadNote } from './local-store';
import { declinedPairs } from './module-match';
import { parseMarketForm, readMarketOffer } from './market-offer';
import { MAX_RANGES, declaredRangesOn, offPeakSentence, parseHcRanges, periodOfDay, periodOn, periodsOfTyped, rangesOfDay, resolveOffPeak, shareOn, slotShares, typedText } from './offpeak';
import { agreePlurals } from './glossary';
import { parseFlags } from './onboarding';
import { STOP_REASONS, parseStopped } from './room-offline';
import { BURNT_SEASONS, MAX_BURNT_STERES, MAX_PURCHASES, SPECIES, parseWood, woodSeasons } from './wood';
import { COMFORT_PAGES, HISTORY_PAGES, METER_PAGES, SETTINGS, TOOLS, parseRoute, routeKey } from './router';
import { LOWER_KINDS, MAX_LOWER_MARKERS, MAX_LOWER_ROOMS, validLower } from './lower';
import { ACT_KINDS, MAX_ACTS, MAX_ACT_NOTE, parseActs, sortActs } from './mes-gestes';
import { MAX_GOAL, goalOf, validGoals } from './goal';
import { MAX_MONTHLY, PLAN_COUNTS, billingPeriod, fairMonthly, regularisation, regularisationText, settleMonthly, validBudgetScope, validPlan } from './bill';
import { ROOM_ID } from './room-id';
import { DEFAULT_LOCK_MINUTES, LOCK_CHOICES, lockMinutes, lockNotice } from './session';
import { readShellyPrefs } from './shelly-prefs';
import { MAX_ANSWERS, isCovered, parseAnswers, parseFires } from './stove-fires';
import { addDays } from './aggregate';
import { CATCH_UP_SERIES, askedInVain, catchUpOf } from './data-quality';
import { INPUT_FIELDS, MAX_ROOFS, ROOF_FIELDS, parseLocation, parseLocationDraft, parsePvgisFile, parseSolarDoc, parseSolarInputs } from './solar';
import { type VoletsDoc, evenings, loadNotes, parseNotesCsv, recentFailures, shutterNames, summarize } from './shutters';
import { readMark } from './storage';
import { opensWith } from './sealed-notes';
import { parseTenant } from './tenant';
import { DEVICE_KINDS, GRID, LEVEL_ORDER, MAX_DEVICES, MAX_NAME, MAX_ROOMS, parsePlan, planJson } from './floorplan';
import { ALERTES, SLOTS, allowedEndpoint, keyBytes, parseDevicePref, parseSubscription, subscriptionJson } from './push';
import { openFromWorker } from './pwa';
import pushCases from './__fixtures__/push-cases.json';

const SEED = 20261110;
const CASES = 2000;

/** mulberry32: small, fast, good enough to spread cases; same seed, same sequence. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rng = () => number;
const pick = <T>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

const KEYS = [
  // fields of the readers fuzzed here
  'threshold', 'days', 'rooms', 'kwhWeek', 'powerKw', 'startHour', 'mode', 'low', 'high', 'share',
  'done', 'tip', 'on', 'leaseFrom', 'leaseTo', 'room', 'from', 'to', 'reason', 'label', 'names',
  'roles', 'amount', 'kwh', 'subscription', 'estimated', 'v', 'kdf', 'iter', 'salt', 'iv', 'ct',
  'at', 'source', 'minutes', '2026-01', '2025-12', 'r-salon',
  'lat', 'lon', 'precision', 'commune', 'roofs', 'name', 'azimuth', 'tilt', 'kwc', 'loss', 'hours', '06-21', 'year', 'priceHp', 'batteryEfficiency',
  // the dangerous ones
  '__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', '',
];
const STRINGS = [
  '', ' ', 'scop', 'curve', 'up', 'down', 'idle', 'main', 'water', 'poele', 'autre', 'constructor',
  '__proto__', 'toString', '2026-01-15', '2026-02-30', '2026-13-01', '0000-00-00', '2026-1-5', '2026-01',
  '9999-12-31', 'PBKDF2-SHA256', '=HYPERLINK("https://x")', '+33 6', '-12', '@SUM(A1)', '\t=1', '\r=1',
  ' =1', 'a;b', 'a,b', 'a"b', 'a\nb', '\ud83d', '\ude00x', '😀', 'é', 'javascript:alert(1)', '%', '%E0%A4%A',
  '<img src=x onerror=alert(1)>', 'x'.repeat(5000), 'NaN', '1e308', '7.4', 'true', 'null',
];
const NUMBERS = [0, -0, 1, -1, 2, 3, 7, 8, 14, 22, 23, 24, 0.5, 2.3, 3.7, 7.4, 11, 40, 500, 501, 600_000, 1e6, 1e7, 1e308, -1e308, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER, 1.5];

/** A value of any type, biased towards the shapes the readers expect. */
function anyValue(r: Rng, depth = 0): unknown {
  const k = r();
  if (k < 0.18) return pick(r, NUMBERS);
  if (k < 0.36) return pick(r, STRINGS);
  if (k < 0.42) return r() < 0.5;
  if (k < 0.47) return null;
  if (k < 0.5) return undefined;
  if (k < 0.55) return randomString(r);
  if (depth > 2) return pick(r, NUMBERS);
  if (k < 0.72) return Array.from({ length: Math.floor(r() * 5) }, () => anyValue(r, depth + 1));
  const o: Record<string, unknown> = {};
  const n = Math.floor(r() * 7);
  // defineProperty: an own « __proto__ » key, as JSON.parse would create it
  for (let i = 0; i < n; i++) Object.defineProperty(o, pick(r, KEYS), { value: anyValue(r, depth + 1), enumerable: true, configurable: true, writable: true });
  return o;
}

function randomString(r: Rng): string {
  const n = Math.floor(r() * 40);
  let s = '';
  for (let i = 0; i < n; i++) s += String.fromCharCode(r() < 0.8 ? 32 + Math.floor(r() * 95) : Math.floor(r() * 0x10000));
  return s;
}

/** The text a reader finds in storage: usually JSON of a value, sometimes garbage. */
function storedText(r: Rng): string | null {
  const k = r();
  if (k < 0.05) return null;
  if (k < 0.15) return randomString(r);
  if (k < 0.2) return pick(r, ['{', '[', 'undefined', '{"__proto__":{"polluted":1}}', '{"constructor":{"prototype":{"polluted":1}}}']);
  try {
    return JSON.stringify(anyValue(r)) ?? 'null';
  } catch {
    return 'null';
  }
}

/** Runs `check` on CASES values; the message names the seed and the case. */
function fuzz(name: string, check: (r: Rng, n: number) => void) {
  const r = mulberry32(SEED ^ hash(name));
  for (let n = 0; n < CASES; n++) {
    try {
      check(r, n);
    } catch (e) {
      throw new Error(`${name} : cas n° ${n} (graine ${SEED}) : ${(e as Error).message}`);
    }
  }
}
async function fuzzAsync(name: string, cases: number, check: (r: Rng, n: number) => Promise<void>) {
  const r = mulberry32(SEED ^ hash(name));
  for (let n = 0; n < cases; n++) {
    try {
      await check(r, n);
    } catch (e) {
      throw new Error(`${name} : cas n° ${n} (graine ${SEED}) : ${(e as Error).message}`);
    }
  }
}
function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A calendar day that exists (2026-02-30 does not). */
const realDay = (s: unknown) => {
  if (typeof s !== 'string' || !DAY.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
};
const isStr = (v: unknown): v is string => typeof v === 'string';
function assert(cond: unknown, what: string): asserts cond {
  if (!cond) throw new Error(what);
}
function notPolluted() {
  assert(!('polluted' in Object.prototype) && ({} as { polluted?: unknown }).polluted === undefined, 'Object.prototype pollué');
}

/** One-slot localStorage: every key reads `raw`. */
function storageWith(raw: string | null): Storage {
  return {
    length: raw === null ? 0 : 1,
    key: () => null,
    getItem: () => raw,
    setItem: () => undefined,
    removeItem: () => undefined,
    clear: () => undefined,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('#359 fuzz : préférences relues de cet appareil', () => {
  it('#452 niveau inférieur : pièces et sonde bornées, repères aux vrais jours, une nature connue', () => {
    const real = (d: string) => new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
    fuzz('validLower', (r) => {
      const marker = () => (r() < 0.5 ? anyValue(r) : { day: pick(r, [...STRINGS, '2026-01-12', '2026-02-30']), kind: anyValue(r), label: anyValue(r) });
      const raw = r() < 0.4 ? anyValue(r) : { rooms: r() < 0.5 ? anyValue(r) : [anyValue(r), 'r-ch2', anyValue(r)], probe: anyValue(r), markers: Array.from({ length: Math.floor(r() * 4) }, marker) };
      const p = validLower(raw);
      assert(Array.isArray(p.rooms) && p.rooms.length <= MAX_LOWER_ROOMS && p.rooms.every((x) => isStr(x) && ROOM_ID.test(x)), 'pièces');
      assert(new Set(p.rooms).size === p.rooms.length, 'pièces en double');
      assert(p.probe === null || (isStr(p.probe) && ROOM_ID.test(p.probe)), 'sonde');
      assert(p.markers.length <= MAX_LOWER_MARKERS, 'trop de repères');
      for (const m of p.markers) {
        assert(isStr(m.day) && real(m.day), `jour ${m.day}`);
        assert(Object.hasOwn(LOWER_KINDS, m.kind), `nature ${m.kind}`);
        assert(isStr(m.label) && m.label.length <= 80, 'précision');
      }
      assert(new Set(p.markers.map((m) => m.day)).size === p.markers.length, 'deux repères le même jour');
    });
  });

  it('#808 mes gestes : vrais jours, nature connue, identifiants sûrs et uniques, précision bornée, relus à l’identique', () => {
    fuzz('parseActs', (r) => {
      const act = () =>
        r() < 0.4
          ? anyValue(r)
          : { id: pick(r, ['g1', 'g2', 'g3', 'g1', '__proto__', 'constructor', 'G 1', '', anyValue(r)]), day: pick(r, [...STRINGS, '2026-01-12', '2024-02-29']), kind: pick(r, [...Object.keys(ACT_KINDS), anyValue(r)]), note: anyValue(r), seen: anyValue(r) };
      const raw = r() < 0.3 ? anyValue(r) : Array.from({ length: Math.floor(r() * 6) }, act);
      const list = parseActs(raw);
      assert(list.length <= MAX_ACTS, 'trop de gestes');
      for (const a of list) {
        assert(realDay(a.day), `jour ${a.day}`);
        assert(Object.hasOwn(ACT_KINDS, a.kind), `nature ${a.kind}`);
        assert(isStr(a.id) && /^[a-z0-9]{1,12}$/.test(a.id), `identifiant ${a.id}`);
        assert(isStr(a.note) && a.note.length <= MAX_ACT_NOTE && a.note === a.note.trim(), 'précision');
        assert(typeof a.seen === 'boolean', 'vu');
      }
      assert(new Set(list.map((a) => a.id)).size === list.length, 'identifiant en double');
      assert(JSON.stringify(sortActs(list)) === JSON.stringify(list), 'ordre');
      assert(JSON.stringify(parseActs(JSON.parse(JSON.stringify(list)))) === JSON.stringify(list), 'relu différemment');
      notPolluted();
    });
  });

  it('#152 objectifs de pièce : clés sûres et propres, pourcentages entiers de 1 à MAX_GOAL', () => {
    fuzz('validGoals', (r) => {
      const raw = r() < 0.4 ? anyValue(r) : Object.fromEntries(Array.from({ length: Math.floor(r() * 5) }, () => [r() < 0.5 ? pick(r, KEYS) : 'r-ch', r() < 0.5 ? pick(r, NUMBERS) : anyValue(r)]));
      const g = validGoals(raw);
      assert(Object.getPrototypeOf(g) === Object.prototype, 'prototype');
      for (const [k, v] of Object.entries(g)) {
        assert(ROOM_ID.test(k) && k !== '__proto__', `pièce ${k}`);
        assert(Number.isInteger(v) && v >= 1 && v <= MAX_GOAL, `objectif ${v}`);
        assert(goalOf(g, k) === v, `relu ${k}`);
      }
      for (const k of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) assert(goalOf(g, k) === null || Object.hasOwn(g, k), `héritée ${k}`);
    });
  });

  it('#802 mensualités : null ou un plan borné, dont la régularisation est un montant fini', () => {
    fuzz('validPlan', (r) => {
      const raw = r() < 0.4 ? anyValue(r) : { monthly: r() < 0.6 ? pick(r, NUMBERS) : anyValue(r), month: r() < 0.6 ? Math.floor(r() * 14) : anyValue(r), ...(r() < 0.5 ? { paid: r() < 0.7 ? { eur: pick(r, NUMBERS), on: r() < 0.7 ? '2027-09-14' : anyValue(r) } : anyValue(r) } : {}), ...(r() < 0.5 ? { count: r() < 0.6 ? pick(r, PLAN_COUNTS) : anyValue(r) } : {}) };
      const plan = validPlan(raw);
      assert(validBudgetScope(raw) === 'heat' || raw === 'home', 'périmètre du budget');
      if (plan === null) return;
      assert(/^count,month,monthly(,paid)?$/.test(Object.keys(plan).sort().join()), 'champs');
      assert(Number.isFinite(plan.monthly) && plan.monthly > 0 && plan.monthly < MAX_MONTHLY, `mensualité ${plan.monthly}`);
      assert(Number.isInteger(plan.month) && plan.month >= 1 && plan.month <= 12, `mois ${plan.month}`);
      assert(PLAN_COUNTS.some((c) => c === plan.count), `nombre ${plan.count}`);
      // what the screens compute from it stays an amount and a real period
      const reg = regularisation({ total: 1500, low: 1400, high: 1600, period: billingPeriod(plan.month, '2028-02-29') }, plan);
      const settle = settleMonthly({ total: 1500, period: billingPeriod(plan.month, '2028-02-29') }, plan, '2028-02-29');
      assert(settle === null || (Number.isInteger(settle.monthly) && settle.monthly >= 0 && settle.left > 0), 'solde');
      assert([reg.paid, reg.due, reg.low, reg.high].every(Number.isFinite), 'régularisation');
      assert(!/NaN|undefined|Infinity/.test(regularisationText(reg, plan.month)), 'texte');
      assert(Number.isInteger(fairMonthly(1500, plan.count)), 'mensualité juste');
      const period = billingPeriod(plan.month, '2028-02-29');
      assert(period.from <= '2028-02-29' && '2028-02-29' <= period.end && !Number.isNaN(Date.parse(period.end)), `période ${period.from} → ${period.end}`);
    });
  });

  it('brouillon de l\'alerte froid : null ou des champs bornés (days ∈ 1, 2, 3)', () => {
    fuzz('parseColdDraft', (r) => {
      const raw = r() < 0.5 ? anyValue(r) : { threshold: pick(r, NUMBERS), days: anyValue(r), rooms: anyValue(r) };
      const c = parseColdDraft(raw);
      if (c === null) return;
      assert(Number.isFinite(c.threshold) && c.threshold >= 5 && c.threshold <= 22, `seuil ${c.threshold}`);
      assert(COLD_DAYS.includes(c.days), `days ${String(c.days)}`);
      assert(Array.isArray(c.rooms) && c.rooms.every((x) => isStr(x) && x.length > 0 && x.length <= 64), 'pièces');
      assert(new Set(c.rooms).size === c.rooms.length, 'pièces en double');
    });
  });

  it('alerte froid partagée : null ou une configuration valide', () => {
    fuzz('parseColdConfig', (r) => {
      const c = parseColdConfig(r() < 0.5 ? anyValue(r) : { threshold: pick(r, NUMBERS), days: anyValue(r), rooms: anyValue(r) });
      if (c === null) return;
      assert(Number.isInteger(c.days) && c.days >= 1 && c.days <= 7, 'days');
      assert(c.rooms.length >= 1 && c.rooms.length <= COLD_MAX_ROOMS && c.rooms.every(isStr), 'pièces');
    });
  });

  it('recharge du véhicule : chaque champ du bon type et borné', () => {
    const powers = [2.3, 3.7, 7.4, 11];
    fuzz('parseEvInput', (r) => {
      const v = parseEvInput(r() < 0.5 ? anyValue(r) : { kwhWeek: anyValue(r), powerKw: anyValue(r), startHour: anyValue(r) }, powers);
      assert(typeof v.kwhWeek === 'number' && v.kwhWeek > 0 && v.kwhWeek <= 500, `kwhWeek ${v.kwhWeek}`);
      assert(powers.includes(v.powerKw), `powerKw ${v.powerKw}`);
      assert(Number.isInteger(v.startHour) && v.startHour >= 0 && v.startHour < 24, `startHour ${v.startHour}`);
    });
  });

  it('#428 #441 #797 heures creuses saisies : des minutes entières bornées, début ≠ fin, une vraie date ou aucune, une saison connue ou aucune, 8 plages au plus', () => {
    const m = (r: Rng) => (r() < 0.5 ? pick(r, [...NUMBERS, 0, 135, 465, 1439, 1440, 795]) : pick(r, ['02:15', '07:45', '23:59', '24:00', '7:45', '13:15', '13:60', ...STRINGS]));
    // #441: « à compter du », a real day or nothing (2026-02-30 and 2026-1-5 are among STRINGS)
    const since = (r: Rng) => (r() < 0.5 ? pick(r, ['2026-03-01', '2025-12-28', '2024-02-29', '2025-02-29', '', null, undefined]) : anyValue(r));
    // #797: « saison », summer, winter or nothing; anything else drops the range
    const season = (r: Rng) => (r() < 0.7 ? pick(r, ['summer', 'winter', 'summer', 'winter', '', null, undefined, 'ete', 'Summer']) : anyValue(r));
    const one = (r: Rng) => {
      const k = r();
      if (k < 0.3) return { from: m(r), to: m(r) };
      if (k < 0.55) return { from: m(r), to: m(r), since: since(r) };
      if (k < 0.8) return { from: m(r), to: m(r), season: season(r) };
      return { from: m(r), to: m(r), since: since(r), season: season(r) };
    };
    fuzz('parseHcRanges', (r) => {
      const raw =
        r() < 0.4
          ? anyValue(r)
          : Array.from({ length: Math.floor(r() * 11) }, () => (r() < 0.7 ? one(r) : anyValue(r)));
      const v = parseHcRanges(raw);
      assert(Array.isArray(v) && v.length <= MAX_RANGES, `longueur ${v.length}`);
      for (const x of v) {
        const keys = Object.keys(x).join();
        assert(['from,to', 'from,to,since', 'from,to,season', 'from,to,since,season'].includes(keys), `clés ${keys}`);
        if (x.season !== undefined) assert(x.season === 'summer' || x.season === 'winter', `saison ${String(x.season)}`);
        for (const k of [x.from, x.to]) assert(Number.isInteger(k) && k >= 0 && k < 1440, `minute ${k}`);
        assert(x.from !== x.to, 'début = fin');
        if (x.since !== undefined) {
          assert(typeof x.since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.since), `date ${String(x.since)}`);
          assert(new Date(`${x.since}T00:00:00Z`).toISOString().slice(0, 10) === x.since, `date réelle ${x.since}`);
        }
      }
      const share = slotShares(v);
      assert(share.length === 48 && share.every((f) => f >= 0 && f <= 1), 'parts');
      // the periods: every range kept once, sorted by day, the undated one first
      const ps = periodsOfTyped(v);
      assert(ps.reduce((s, p) => s + p.ranges.length, 0) === v.length, 'plages perdues');
      for (let k = 1; k < ps.length; k++) assert(ps[k].since !== null && (ps[k - 1].since === null || ps[k - 1].since! < ps[k].since!), 'ordre des périodes');
      // #797: per season, a range of the other season only is left out, no other is lost
      const seasoned = v.some((x) => x.season);
      for (const s of ['summer', 'winter'] as const) {
        const kept = periodsOfTyped(v, s).reduce((n, p) => n + p.ranges.length, 0);
        assert(kept === v.filter((x) => !x.season || x.season === s).length, `plages de la saison ${s}`);
      }
      for (const read of [null, [{ from: 60, to: 420 }]]) {
        const o = resolveOffPeak(read, v);
        assert(!!o.seasonal === seasoned, 'saisons annoncées sans saison saisie, ou l’inverse');
        assert(Object.keys(o).join() === (seasoned ? 'ranges,share,source,periods,seasonal' : 'ranges,share,source,periods'), 'clés du résultat');
        for (const day of ['1990-01-01', '2027-03-31', '2027-04-01', '2027-10-31', '2099-12-31']) {
          const share = shareOn(o, day);
          assert(share.length === 48 && share.every((f) => f >= 0 && f <= 1), 'parts du jour');
          const ranges = rangesOfDay(o, day);
          // a day always has off-peak hours, and its shares are those of its ranges
          assert(ranges.length > 0 && share === periodOfDay(o, day)!.share && ranges === periodOfDay(o, day)!.ranges, `plages du jour ${day}`);
          // without a typed season, the season of the day changes nothing: the period in force, as before #797
          if (!seasoned) assert(ranges === periodOn(o.periods, day)!.ranges, `sans saison, la période du jour ${day}`);
          const declared = declaredRangesOn(v, day);
          assert(declared === null || (seasoned && declared.length > 0), 'plages de saison sans saison saisie');
          if (declared && read) assert(JSON.stringify(declared) === JSON.stringify(ranges), 'les plages de saison passent avant les relevés');
        }
        assert(typeof offPeakSentence(o) === 'string' && typeof typedText(v) === 'string', 'texte');
      }
      notPolluted();
    });
  });

  it('pompe à chaleur : chaque champ du bon type et borné', () => {
    const shares = [1, 0.75, 0.5];
    fuzz('parseHeatPumpInputs', (r) => {
      const v = parseHeatPumpInputs(r() < 0.5 ? anyValue(r) : { mode: anyValue(r), low: anyValue(r), high: anyValue(r), share: anyValue(r) }, shares);
      assert(v.mode === 'scop' || v.mode === 'curve', 'mode');
      for (const x of [v.low, v.high]) assert(typeof x === 'number' && x >= 1 && x <= 8, `COP ${x}`);
      assert(shares.includes(v.share), 'part');
    });
  });

  it('liens Home Assistant : des chaînes seulement, sans pollution', () => {
    fuzz('parseHaLinks', (r) => {
      const text = storedText(r);
      let v: unknown = null;
      try {
        v = JSON.parse(text ?? '{}');
      } catch {
        return; // the view catches it and falls back to {}
      }
      const links = parseHaLinks(v);
      assert(Object.getPrototypeOf(links) === Object.prototype, 'prototype remplacé');
      assert(Object.values(links).every(isStr), 'valeur non textuelle');
      notPolluted();
    });
  });

  it('votes de l\'analyse : mois → up | down', () => {
    fuzz('loadVotes', (r) => {
      const votes = loadVotes(storageWith(storedText(r)));
      for (const [k, x] of Object.entries(votes)) assert(/^\d{4}-\d{2}$/.test(k) && (x === 'up' || x === 'down'), `vote ${k}`);
      notPolluted();
    });
  });

  it('premier lancement : deux booléens', () => {
    fuzz('parseFlags', (r) => {
      const f = parseFlags(storedText(r), r() < 0.5);
      assert(typeof f.done === 'boolean' && typeof f.tip === 'boolean', 'drapeaux');
    });
  });

  it('mode locataire : jours valides et bail ordonné', () => {
    fuzz('parseTenant', (r) => {
      const t = parseTenant(r() < 0.5 ? anyValue(r) : { on: anyValue(r), leaseFrom: anyValue(r), leaseTo: anyValue(r) });
      assert(typeof t.on === 'boolean', 'on');
      assert(t.leaseFrom === null || DAY.test(t.leaseFrom), 'leaseFrom');
      assert(t.leaseTo === null || (DAY.test(t.leaseTo) && (!t.leaseFrom || t.leaseTo >= t.leaseFrom)), 'leaseTo');
    });
  });

  it('pièces arrêtées : une raison connue (pas « constructor »), un libellé ≤ 60', () => {
    fuzz('parseStopped', (r) => {
      const raw = r() < 0.5 ? anyValue(r) : Array.from({ length: 3 }, () => ({ room: pick(r, STRINGS), from: pick(r, STRINGS), reason: pick(r, STRINGS), label: anyValue(r) }));
      for (const s of parseStopped(raw)) {
        assert(Object.hasOwn(STOP_REASONS, s.reason), `raison ${s.reason}`);
        assert(isStr(s.room) && s.room.length > 0 && s.room.length <= 64 && DAY.test(s.from), 'pièce');
        assert(isStr(s.label) && s.label.length <= 60, 'libellé');
      }
    });
  });

  it('#366 bois du poêle : essence connue, jours réels, valeurs bornées, 60 achats au plus', () => {
    fuzz('parseWood', (r) => {
      const field = () => (r() < 0.2 ? anyValue(r) : r() < 0.2 ? pick(r, STRINGS) : r() < 0.5 ? 1 + Math.floor(r() * 50) : (r() - 0.3) * 10 ** Math.floor(r() * 6));
      const raw =
        r() < 0.3
          ? anyValue(r)
          : {
              purchases: Array.from({ length: Math.floor(r() * 70) }, () => ({ day: r() < 0.5 ? '2026-01-15' : pick(r, STRINGS), steres: field(), species: r() < 0.5 ? pick(r, ['chene', 'resineux']) : pick(r, STRINGS), moisture: field(), price: field() })),
              burnt:
                r() < 0.3
                  ? anyValue(r)
                  : Array.from({ length: Math.floor(r() * 70) }, () => ({
                      season: r() < 0.6 ? 2020 + Math.floor(r() * 10) : field(),
                      ...(r() < 0.6 ? { steres: field() } : {}),
                      ...(r() < 0.5 ? { left: field() } : {}),
                    })),
              efficiency: field(),
              kwhPerStere: r() < 0.5 ? anyValue(r) : { chene: field(), [pick(r, KEYS)]: field() },
            };
      const w = parseWood(raw);
      assert(w.purchases.length <= MAX_PURCHASES, 'trop d’achats');
      for (const p of w.purchases) {
        assert(Object.hasOwn(SPECIES, p.species), `essence ${p.species}`);
        assert(DAY.test(p.day) && new Date(`${p.day}T00:00:00Z`).toISOString().startsWith(p.day), `jour ${p.day}`);
        assert(p.steres >= 0.1 && p.steres <= 100 && p.moisture >= 5 && p.moisture <= 60 && p.price >= 0 && p.price <= 100000, 'valeurs');
      }
      // #465: one bounded quantity per reading, one reading per season, and a stock never negative
      assert(w.burnt.length <= MAX_PURCHASES && new Set(w.burnt.map((b) => b.season)).size === w.burnt.length, 'relevés par saison');
      for (const b of w.burnt) {
        const q = Object.keys(b).filter((k) => k !== 'season');
        assert(Number.isInteger(b.season) && b.season >= BURNT_SEASONS[0] && b.season <= BURNT_SEASONS[1], `saison ${b.season}`);
        assert(q.length === 1 && (q[0] === 'steres' || q[0] === 'left'), `quantité ${q.join(',')}`);
        const v = (b.steres ?? b.left)!;
        assert(Number.isFinite(v) && v >= 0 && v <= MAX_BURNT_STERES, 'stères relevés');
      }
      for (const s of woodSeasons(w)) assert([s.steres, s.left, s.kwh, s.eur, s.short].every((v) => Number.isFinite(v) && v >= -1e-9), `saison ${s.season}`);
      assert(w.efficiency >= 10 && w.efficiency <= 100, 'rendement');
      assert(Object.keys(w.kwhPerStere).every((k) => Object.hasOwn(SPECIES, k)) && Object.values(w.kwhPerStere).every((v) => v >= 500 && v <= 3000), 'kWh par stère');
    });
  });

  it('#1054 tableau électrique : bornes, valeurs connues, noms propres, relu à l’identique ; une pièce coupée a un circuit coupé', () => {
    fuzz('parsePanel', (r) => {
      const some = <T>(n: number, f: () => T): (T | unknown)[] => Array.from({ length: Math.floor(r() * n) }, () => (r() < 0.1 ? anyValue(r) : f()));
      const word = () => (r() < 0.5 ? randomString(r) : pick(r, STRINGS));
      const raw =
        r() < 0.2
          ? anyValue(r)
          : {
              boards: some(5, () => ({
                name: word(),
                rows: some(r() < 0.05 ? 9 : 3, () => ({
                  rcd: r() < 0.6 ? pick(r, ['', 'AC', 'A']) : word(),
                  breakers: some(r() < 0.05 ? 40 : 4, () => ({ label: word(), amps: pick(r, NUMBERS), use: r() < 0.6 ? pick(r, ['radiateur', 'chauffe-eau', 'prises']) : word(), room: r() < 0.6 ? pick(r, ['r-salon', 'r-ce']) : word(), off: r() < 0.6 ? r() < 0.5 : anyValue(r) })),
                })),
              })),
            };
      const p = parsePanel(raw);
      notPolluted();
      if (!p) return;
      assert(p.boards.length >= 1 && p.boards.length <= MAX_BOARDS && p.boards.every((b) => b.rows.length <= MAX_ROWS), 'bornes');
      const all = breakersOf(p);
      assert(all.length <= MAX_BREAKERS, `${all.length} disjoncteurs`);
      for (const c of all) {
        assert(isStr(c.label) && Array.from(c.label).length <= MAX_NAME && c.label.isWellFormed() && !/\p{Cc}/u.test(c.label), 'nom');
        assert((c.amps === 0 || RATINGS.includes(c.amps)) && Object.hasOwn(USES, c.use) && typeof c.off === 'boolean' && (c.room === '' || ROOM_ID.test(c.room)), 'valeurs');
      }
      for (const id of cutRooms(p, [{ id: 'r-salon', category: 'heating' }, { id: 'r-ce', category: 'water_heater' }])) assert(all.some((c) => c.room === id && c.off), `coupée sans circuit coupé : ${id}`);
      assert(panelJson(p) === panelJson(parsePanel(JSON.parse(panelJson(p)))!), 'relecture différente');
    });
  });

  it('#202 plan de la maison : niveaux connus une fois, tout dans la grille, ids uniques, noms propres, relu à l’identique', () => {
    fuzz('parsePlan', (r) => {
      const n = () => (r() < 0.7 ? Math.floor(r() * (GRID + 4)) - 2 : pick(r, NUMBERS));
      const id = () => (r() < 0.6 ? `${pick(r, ['p', 'a'])}${Math.floor(r() * 6)}` : pick(r, STRINGS));
      const raw =
        r() < 0.2
          ? anyValue(r)
          : {
              levels: Array.from({ length: Math.floor(r() * 6) }, () =>
                r() < 0.15
                  ? anyValue(r)
                  : {
                      id: r() < 0.7 ? pick(r, ['cave', 'rdc', 'etage']) : pick(r, STRINGS),
                      rooms: Array.from({ length: Math.floor(r() * 8) }, () =>
                        r() < 0.1 ? anyValue(r) : { id: id(), name: r() < 0.5 ? randomString(r) : pick(r, STRINGS), x: n(), y: n(), w: n(), h: n(), room: pick(r, STRINGS), module: r() < 0.5 ? 'm0' : anyValue(r) },
                      ),
                      devices: Array.from({ length: Math.floor(r() * 8) }, () =>
                        r() < 0.1 ? anyValue(r) : { id: id(), kind: r() < 0.6 ? pick(r, Object.keys(DEVICE_KINDS)) : pick(r, STRINGS), ref: pick(r, STRINGS), x: n(), y: n() },
                      ),
                    },
              ),
            };
      const p = parsePlan(raw);
      notPolluted();
      if (!p) return;
      const order = p.levels.map((l) => LEVEL_ORDER.indexOf(l.id));
      assert(order.every((i, k) => i >= 0 && (k === 0 || i > order[k - 1])), `niveaux ${p.levels.map((l) => l.id).join(',')}`);
      const ids = p.levels.flatMap((l) => [...l.rooms, ...l.devices].map((x) => x.id));
      assert(new Set(ids).size === ids.length, 'ids en double');
      for (const l of p.levels) {
        assert(l.rooms.length <= MAX_ROOMS && l.devices.length <= MAX_DEVICES, 'trop d’éléments');
        for (const x of l.rooms) {
          assert([x.x, x.y, x.w, x.h].every(Number.isInteger) && x.x >= 0 && x.y >= 0 && x.w >= 1 && x.h >= 1 && x.x + x.w <= GRID && x.y + x.h <= GRID, `pièce ${x.id} hors grille`);
          assert(isStr(x.name) && Array.from(x.name).length <= MAX_NAME && !/\p{Cc}/u.test(x.name) && x.name === x.name.trim(), 'nom');
          assert(x.name.isWellFormed(), 'nom mal formé');
        }
        for (const d of l.devices) {
          assert(Object.hasOwn(DEVICE_KINDS, d.kind) && Number.isInteger(d.x) && Number.isInteger(d.y) && d.x >= 0 && d.y >= 0 && d.x < GRID && d.y < GRID, `appareil ${d.id}`);
          assert(isStr(d.ref) && d.ref.length <= 40 && !/[<>"' ]/.test(d.ref), 'référence');
        }
      }
      const text = planJson(p);
      assert(planJson(parsePlan(JSON.parse(text))!) === text, 'relu différemment');
    });
  });

  it('#469 flambées du poêle : jours réels, plages dans l’ordre, flambées dedans, nombres bornés', () => {
    const day = (r: () => number) => (r() < 0.7 ? addDays('2026-01-01', Math.floor(r() * 60)) : pick(r, STRINGS));
    const n = (r: () => number) => (r() < 0.2 ? anyValue(r) : r() < 0.6 ? Math.floor(r() * 60) : (r() - 0.3) * 10 ** Math.floor(r() * 4));
    fuzz('parseFires', (r) => {
      const raw =
        r() < 0.3
          ? anyValue(r)
          : {
              covered: r() < 0.2 ? anyValue(r) : Array.from({ length: Math.floor(r() * 8) }, () => (r() < 0.2 ? anyValue(r) : [day(r), day(r)])),
              fires: r() < 0.2 ? anyValue(r) : Object.fromEntries(Array.from({ length: Math.floor(r() * 20) }, () => [day(r), r() < 0.2 ? anyValue(r) : [n(r), n(r), n(r), n(r)]])),
            };
      const f = parseFires(raw);
      if (!f) return;
      let prev = '';
      for (const [a, b] of f.covered) {
        assert(DAY.test(a) && DAY.test(b) && a <= b && a > prev, `plage ${a} → ${b}`);
        prev = b;
      }
      for (const [d, x] of f.fires) {
        assert(DAY.test(d) && isCovered(f, d), `jour ${d}`);
        assert(Number.isInteger(x.start) && x.start >= 0 && x.start <= 47 && x.slots >= 1 && x.slots <= 48 && x.witnesses >= 1 && x.rise >= 0 && x.rise <= 40, 'valeurs');
      }
    });
    fuzz('parseAnswers', (r) => {
      const raw = r() < 0.3 ? anyValue(r) : Object.fromEntries(Array.from({ length: Math.floor(r() * 30) }, () => [day(r), r() < 0.7 ? r() < 0.5 : anyValue(r)]));
      const a = parseAnswers(raw);
      assert(a.size <= MAX_ANSWERS, 'trop de réponses');
      for (const [d, v] of a) assert(DAY.test(d) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d) && typeof v === 'boolean', `réponse ${d}`);
    });
  });

  it('prises Shelly et Meross (#702) : noms ≤ 60 caractères, rôles main | water', () => {
    // #702: the names of the Meross plugs (m0…) are kept by the same reader as Shelly's (p0…)
    vi.stubGlobal('localStorage', storageWith(JSON.stringify({ names: { p0: 'Prise A', m0: ' Appareil 1 ', m1: '' }, roles: { m0: 'water', m1: 'x' } })));
    expect(readShellyPrefs('data')).toEqual({ names: { p0: 'Prise A', m0: 'Appareil 1' }, roles: { m0: 'water' } });
    fuzz('readShellyPrefs', (r) => {
      vi.stubGlobal('localStorage', storageWith(storedText(r)));
      const p = readShellyPrefs('data');
      assert(Object.values(p.names).every((n) => isStr(n) && n.length > 0 && n.length <= 60), 'noms');
      assert(Object.values(p.roles).every((x) => x === 'main' || x === 'water'), 'rôles');
      notPolluted();
    });
  });

  it('#467 liaisons module ↔ pièce refusées : un ensemble de chaînes, jamais d’exception', () => {
    fuzz('declinedPairs', (r) => {
      const v = anyValue(r);
      const s = declinedPairs(Array.isArray(v) || r() < 0.5 ? v : [v, randomString(r)]);
      assert([...s].every(isStr), 'chaînes');
    });
  });

  it('soirs volets fermés : des jours triés, sans doublon', () => {
    fuzz('loadNotes', (r) => {
      vi.stubGlobal('localStorage', storageWith(storedText(r)));
      const days = loadNotes('data');
      assert(days.every(realDay), 'jour');
      assert(days.every((d, i) => i === 0 || days[i - 1] < d), 'ordre ou doublon');
    });
    fuzz('parseNotesCsv', (r) => {
      const day = () => pick(r, ['2026-01-15', '2024-02-29', '2025-02-29', '2025-13-45', '2026-00-00', ...STRINGS]);
      const text = r() < 0.1 ? randomString(r) : Array.from({ length: Math.floor(r() * 5) }, () => `${day()}${pick(r, ['', ';1', ';0', ',non'])}`).join('\n');
      const { days } = parseNotesCsv(text);
      assert(days.every(realDay), `jour ${days}`);
      assert(days.every((d, i) => i === 0 || days[i - 1] < d), 'ordre ou doublon');
    });
  });

  it('relevé des volets (#200) : document déchiffré quelconque, jamais d\'exception', () => {
    fuzz('volets', (r) => {
      const day = () => pick(r, ['2026-01-01', '2026-01-02', '2026-01-03', '__proto__', 'x', ...STRINGS]);
      const doc =
        r() < 0.5
          ? (anyValue(r) as VoletsDoc)
          : ({
              received: pick(r, ['2026-01-03', 5, null]),
              shutters: r() < 0.5 ? anyValue(r) : { v0: { name: anyValue(r, 2) }, __proto__: { name: 'x' } },
              days: Object.fromEntries(
                Array.from({ length: 4 }, () => [
                  day(),
                  r() < 0.3
                    ? anyValue(r)
                    : { evening: anyValue(r, 2), err: anyValue(r, 2), shutters: { v0: { close: anyValue(r, 2), at22: anyValue(r, 2), mean: anyValue(r, 2) } } },
                ]),
              ),
            } as unknown as VoletsDoc);
      const ev = evenings(doc, ['2026-01-02']);
      assert(ev.known === null || [...ev.known].every((d) => DAY.test(d)), 'soirs connus : des jours');
      assert([...ev.closed].every((d) => DAY.test(d) && (ev.known === null || ev.known.has(d))), 'soirs fermés connus');
      const names = shutterNames(doc);
      assert([...names.values()].every((n) => isStr(n) && n.length > 0), 'noms');
      for (const s of summarize(doc, '2026-01-03')) {
        assert(s.close === null || (Number.isInteger(s.close) && s.close >= 0 && s.close < 1440), 'heure');
        assert(s.mean === null || (s.mean >= 0 && s.mean <= 100), 'position');
        assert(s.closedAt22 <= s.knownAt22 && s.knownAt22 <= s.days, 'décomptes');
      }
      assert(recentFailures(doc, '2026-01-03').every(([d, m]) => DAY.test(d) && isStr(m)), 'échecs');
      notPolluted();
    });
  });

  it('#569 méta du rattrapage relue : séries connues, jours et mois valides, comptes entiers, jamais d\'exception', () => {
    fuzz('catch-up', (r) => {
      const month = () => pick(r, ['2023-09', '2024-03', '__proto__', 'constructor', '2024-13', 'x', ...STRINGS]);
      const raw =
        r() < 0.4
          ? anyValue(r)
          : {
              at: Object.fromEntries(Array.from({ length: 3 }, () => [pick(r, [...CATCH_UP_SERIES, '__proto__', 'x']), pick(r, ['2026-11-14', ...STRINGS])])),
              months: Object.fromEntries(
                Array.from({ length: 3 }, () => [
                  pick(r, [...CATCH_UP_SERIES, '__proto__', 'toString']),
                  r() < 0.3 ? anyValue(r) : Object.fromEntries(Array.from({ length: 3 }, () => [month(), [pick(r, NUMBERS), pick(r, NUMBERS)]])),
                ]),
              ),
              // #581: the rooms asked, per series: any room id (« __proto__ » included), month -> day
              ...(r() < 0.7
                ? {
                    rooms:
                      r() < 0.2
                        ? anyValue(r)
                        : Object.fromEntries(
                            Array.from({ length: 2 }, () => [
                              pick(r, [...CATCH_UP_SERIES, '__proto__']),
                              r() < 0.2
                                ? anyValue(r)
                                : Object.fromEntries(Array.from({ length: 2 }, () => [pick(r, ['100', '__proto__', 'constructor', ...STRINGS]), r() < 0.2 ? anyValue(r) : Object.fromEntries(Array.from({ length: 2 }, () => [month(), pick(r, ['2026-11-14', ...STRINGS])]))])),
                            ]),
                          ),
                  }
                : {}),
            };
      const c = catchUpOf(raw);
      if (c) {
        assert(Object.keys(c.at).every((k) => (CATCH_UP_SERIES as readonly string[]).includes(k) && DAY.test(c.at[k])), 'séries et jours');
        for (const cells of Object.values(c.months)) {
          for (const [m, v] of Object.entries(cells)) assert(/^\d{4}-\d{2}$/.test(m) && v.every((n) => Number.isInteger(n) && n >= 0), 'mois et comptes');
        }
        for (const [s, map] of Object.entries(c.rooms ?? {})) {
          assert(Object.hasOwn(c.at, s) && map instanceof Map, 'pièces : série connue, dans une Map');
          for (const ms of map!.values()) for (const [m, d] of Object.entries(ms)) assert(/^\d{4}-\d{2}$/.test(m) && DAY.test(d), 'pièces : mois et jours');
        }
        for (const s of CATCH_UP_SERIES) {
          for (const room of [undefined, '100', '__proto__', 'constructor']) {
            const at = askedInVain(c, s, '2023-09-10', '2024-03-20', room);
            assert(at === null || DAY.test(at), 'jour du rattrapage');
          }
        }
      }
      notPolluted();
    });
  });

  it('budget IA relu dans la méta (#729) : jamais d\'exception, des nombres finis', () => {
    const now = new Date(Date.UTC(2026, 11, 3, 12));
    fuzz('iaBudgetState', (r) => {
      const maybe = (v: () => unknown) => (r() < 0.25 ? anyValue(r) : v());
      const raw =
        r() < 0.2
          ? anyValue(r)
          : {
              months: maybe(() => ({ [pick(r, ['2026-12', '2026-11', '__proto__'])]: maybe(() => ({ calls: anyValue(r), cost_usd: pick(r, NUMBERS) })) })),
              days: maybe(() => ({ [pick(r, ['2026-12-03', '2026-12-02', 'constructor'])]: maybe(() => ({ calls: pick(r, NUMBERS) })) })),
              limits: maybe(() => ({ day_calls: pick(r, NUMBERS), month_usd: pick(r, NUMBERS) })),
              breaker: anyValue(r),
              alerts: maybe(() => [pick(r, STRINGS), anyValue(r)]),
            };
      const s = iaBudgetState(raw, now);
      if (s) {
        assert(Number.isFinite(s.spent) && s.spent >= 0 && Number.isFinite(s.callsToday) && s.callsToday >= 0, 'dépense et appels');
        assert([s.cap, s.capToday].every((v) => v === null || (Number.isFinite(v) && v >= 0)), 'plafonds');
        assert(s.alerts.every(isStr), 'alertes');
        assert(!/NaN|Infinity|undefined|null/.test(iaBudgetLine(s)), 'ligne');
      }
      notPolluted();
    });
  });

  // #841: the inactivity delay, whoever reads it back (preference, menu, IdleLock, idleSince):
  // one of the menu's, the value itself when it is one, the default otherwise (never « off »).
  it('#841 délai de verrouillage : toujours un choix du menu, le défaut sinon', () => {
    fuzz('lockMinutes', (r) => {
      const v = r() < 0.3 ? pick(r, [...LOCK_CHOICES, 7, -5, 1e12, null, '15']) : anyValue(r);
      const m = lockMinutes(v);
      assert((LOCK_CHOICES as readonly unknown[]).includes(m), `délai ${String(m)}`);
      assert(m === ((LOCK_CHOICES as readonly unknown[]).includes(v) ? v : DEFAULT_LOCK_MINUTES), `délai (${typeof v}) → ${m}`);
    });
  });

  it('marque « rester connecté » et raison du verrouillage : jamais d\'exception', () => {
    fuzz('readMark+lockNotice', (r) => {
      vi.stubGlobal('localStorage', storageWith(storedText(r)));
      const m = readMark();
      assert(m === null || (typeof m.at === 'number' && isStr(m.source)), 'marque');
      assert(isStr(lockNotice()), 'message');
    });
  });

  // #840: the state of the app read back at every opening (app.ts loadState). `compareYears: "x"`,
  // `rooms: 5` or `compareYears: null` made setDataset throw, and the page stayed on « Chargement ».
  it('#840 état de l’appli relu : chaque champ de son type et dans ses bornes, et setDataset ne lève jamais', async () => {
    vi.stubGlobal('document', { baseURI: 'https://exemple.github.io/', getElementById: () => null });
    vi.stubGlobal('localStorage', storageWith(null));
    vi.resetModules();
    const app = await import('./app');
    const { LOCK_CHOICES } = await import('./session');
    const { validContract } = await import('./contract');
    const fields = Object.keys(app.DEFAULT) as (keyof typeof app.DEFAULT)[];
    const nullable = new Set(['rooms', 'compareSeasons', 'roomsYear', 'focusRoom', 'analyseYear', 'tempRoom', 'reportYear', 'simKva', 'pinnedRoom']);
    // half the cases are an object of state fields (and the legacy `price`, `household`), the
    // values of any type or taken from the real ones (a year of the dataset, a room id)
    const real: Record<string, unknown[]> = { compareYears: [[2024, 2025], [2025, 1e308]], rooms: [['s', 'w'], ['s', 5]], view: ['overview', 'piece-s'], lockAfter: [5, 60, 0, 7] };
    const stateLike = (r: Rng) => {
      const o: Record<string, unknown> = {};
      for (const k of [...fields, 'price', 'household', '__proto__', 'constructor']) {
        if (r() < 0.35) Object.defineProperty(o, k, { value: real[k] && r() < 0.5 ? pick(r, real[k]) : anyValue(r), enumerable: true, configurable: true, writable: true });
      }
      return o;
    };
    const rec = (y: number, room: string) => ({ day: `${y}-01-15`, room, cat: room === 'w' ? 'water_heater' : 'heating', kwh: 2 });
    const dataset = {
      source: 'demo',
      key: {},
      meta: { home: { id: 'h', name: 'M', timezone: 'Europe/Paris' }, rooms: [{ id: 's', name: 'Salon', category: 'heating', module_types: [] }, { id: 'w', name: 'Chauffe-eau', category: 'water_heater', module_types: [] }], years: [2024, 2025], first_day: '2024-01-15', last_day: '2025-01-15', updated: '' },
      records: [rec(2024, 's'), rec(2025, 's'), rec(2025, 'w')],
      tariffs: new Map(), temps: new Map(), weather: null, indoor: new Map(), linky: new Map(), insights: null, estimated: new Set(), coverage: null, trve: [], offers: new Map(), pmax: new Map(), tempo: { rows: [], days: new Map() }, station: null,
    } as unknown as Parameters<typeof app.setDataset>[0];
    fuzz('loadState', (r) => {
      let text: string | null;
      try {
        text = r() < 0.4 ? storedText(r) : JSON.stringify(stateLike(r));
      } catch {
        text = null;
      }
      vi.stubGlobal('localStorage', storageWith(text));
      const s = app.loadState();
      assert(Object.keys(s).sort().join() === [...fields].sort().join(), 'champs en plus ou en moins');
      for (const k of fields) {
        const v = s[k] as unknown;
        if (v === null) assert(nullable.has(k), `${k} null`);
        else if (app.DEFAULT[k] !== null) assert(typeof v === typeof app.DEFAULT[k] && Array.isArray(v) === Array.isArray(app.DEFAULT[k]), `${k} : ${typeof v}`);
      }
      assert(s.compareYears.every(Number.isInteger) && (s.compareSeasons ?? []).every(Number.isInteger), 'années');
      assert((s.rooms === null || Array.isArray(s.rooms)) && (s.rooms ?? []).every(isStr) && s.moduleMatchNo.every(isStr), 'pièces');
      assert(s.compareSeasons === null || Array.isArray(s.compareSeasons), 'saisons');
      for (const k of ['roomsYear', 'analyseYear', 'reportYear'] as const) assert(s[k] === null || Number.isInteger(s[k]), k);
      for (const k of ['focusRoom', 'tempRoom', 'pinnedRoom'] as const) assert(s[k] === null || isStr(s[k]), k);
      assert((LOCK_CHOICES as readonly number[]).includes(s.lockAfter), `verrouillage ${s.lockAfter}`);
      assert(Number.isFinite(s.kva) && Number.isFinite(s.comfortThreshold) && (s.simKva === null || Number.isFinite(s.simKva)), 'nombres');
      assert(Object.values(s.prices).every((p) => p === null || (Number.isFinite(p) && p >= 0)), 'prix');
      assert(!s.contracts.length || validContract(s.contracts) !== null, 'contrats');
      assert(Object.values(s.roomModuleMap).every(isStr), 'liaisons');
      notPolluted();
      // the state as the page installs it, then a dataset opened against it
      app.setState(s);
      app.setDataset(null);
      app.setDataset(dataset);
      assert(app.state.compareYears.every((y) => dataset!.meta.years.includes(y)), 'années gardées hors du jeu');
    });
    vi.resetModules();
  });
});

describe('#800 fuzz : notifications (préférence relue, abonnement du navigateur, message du service worker)', () => {
  const codes: readonly string[] = ALERTES.map((a) => a.code);
  const good = pushCases.subscriptions.valid[0].raw;
  const calme = (r: Rng) => (r() < 0.5 ? anyValue(r) : { from: pick(r, [...NUMBERS, 1320, 480]), to: pick(r, [...NUMBERS, 480, 0]) });
  const quietOk = (q?: { from: number; to: number }) => q === undefined || ([q.from, q.to].every((m) => Number.isInteger(m) && m >= 0 && m < 1440) && q.from !== q.to);
  const HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com)$/;

  it('préférence de l’appareil : null, ou un emplacement de 1 à SLOTS, des alertes connues une fois, une marque en hexadécimal', () => {
    fuzz('parseDevicePref', (r) => {
      const raw = r() < 0.5 ? anyValue(r) : { slot: pick(r, [...NUMBERS, 1, 2, 6]), alertes: r() < 0.5 ? anyValue(r) : [pick(r, codes), pick(r, STRINGS), pick(r, codes)], id: r() < 0.6 ? '0123456789abcdef' : anyValue(r), calme: calme(r) };
      const p = parseDevicePref(raw);
      notPolluted();
      if (p === null) return;
      assert(Number.isInteger(p.slot) && p.slot >= 1 && p.slot <= SLOTS, `emplacement ${p.slot}`);
      assert(/^[0-9a-f]{16}$/.test(p.id), `marque ${p.id}`);
      assert(p.alertes.every((a) => codes.includes(a)) && new Set(p.alertes).size === p.alertes.length, 'alertes');
      assert(quietOk(p.calme), 'plage calme');
      assert(JSON.stringify(parseDevicePref(JSON.parse(JSON.stringify(p)))) === JSON.stringify(p), 'relue différente');
    });
  });

  it('abonnement : null, ou une adresse https d’un service de push connu, des clés de la bonne taille, des alertes connues, relu à l’identique', () => {
    fuzz('parseSubscription', (r) => {
      const k = r();
      const raw =
        k < 0.3
          ? anyValue(r)
          : {
              endpoint: k < 0.6 ? good.endpoint : pick(r, [...pushCases.endpoints.allowed, ...pushCases.endpoints.refused, ...STRINGS, `https://${randomString(r)}`, `https://fcm.googleapis.com${randomString(r)}`]),
              keys: r() < 0.7 ? { p256dh: r() < 0.7 ? good.keys.p256dh : anyValue(r), auth: r() < 0.7 ? good.keys.auth : anyValue(r) } : anyValue(r),
              vapid: r() < 0.7 ? good.vapid : anyValue(r),
              alertes: r() < 0.4 ? undefined : r() < 0.5 ? [pick(r, codes), pick(r, STRINGS)] : anyValue(r),
              calme: calme(r),
            };
      const s = parseSubscription(raw);
      notPolluted();
      if (s === null) return;
      const u = new URL(s.endpoint);
      assert(u.protocol === 'https:' && !u.port && !u.username && !u.password && HOSTS.test(u.hostname), `adresse ${s.endpoint}`);
      assert(s.endpoint.length <= 2000, 'adresse trop longue');
      assert(keyBytes(s.keys.p256dh)?.length === 65 && keyBytes(s.keys.auth)?.length === 16 && keyBytes(s.vapid)?.length === 32, 'tailles des clés');
      assert(s.alertes.every((a) => codes.includes(a)) && new Set(s.alertes).size === s.alertes.length, 'alertes');
      assert(quietOk(s.calme), 'plage calme');
      assert(JSON.stringify(parseSubscription(JSON.parse(subscriptionJson(s)))) === JSON.stringify(s), 'relu différent');
    });
  });

  it('adresse d’un service de push : jamais d’exception, jamais un autre hôte', () => {
    fuzz('allowedEndpoint', (r) => {
      const host = pick(r, ['fcm.googleapis.com', 'web.push.apple.com', 'exemple.org', 'fcm.googleapis.com.exemple.org', 'push.apple.com', '.push.apple.com', 'xn--80ak6aa92e.com', '[::1]', '127.0.0.1']);
      const url = r() < 0.3 ? anyValue(r) : `${pick(r, ['https://', 'http://', 'HTTPS://', 'https:/', '', 'javascript:'])}${pick(r, ['', 'u@', 'u:p@'])}${host}${pick(r, ['', ':443', ':8443', ':'])}/${randomString(r)}`;
      if (!allowedEndpoint(url)) return;
      const u = new URL(url);
      assert(u.protocol === 'https:' && !u.port && !u.username && !u.password && HOSTS.test(u.hostname), `adresse acceptée : ${url}`);
      assert(!/^https:\/\/[^/]*:/.test(url), `port écrit : ${url}`);
    });
  });

  it('message du service worker : seule une page de l’appli est ouverte', () => {
    fuzz('openFromWorker', (r) => {
      const gone: string[] = [];
      const data = r() < 0.4 ? anyValue(r) : { type: pick(r, ['OPEN_PAGE', 'SKIP_WAITING', ...STRINGS]), hash: pick(r, ['#usages-veille', '#etat', '#', 'etat', ...STRINGS, `#${randomString(r)}`]) };
      openFromWorker(data, (h) => gone.push(h));
      assert(gone.every((h) => /^#[a-z0-9-]{1,80}$/.test(h)), `adresse ouverte : ${gone.join()}`);
      assert(gone.length <= 1, 'plusieurs pages');
    });
  });
});

describe('#359 fuzz : adresses, facture, CSV, enveloppes', () => {
  const ROUTE_WORDS = ['', '#', '#/', 'accueil', 'pieces', 'historique', 'compteur', 'usages', 'outils', 'parametres', 'piece-', 'outils-', 'parametres-', 'compteur-', 'usages-', 'absences', 'volets', 'bienvenue', 'bienvenue-', 'expliquer-', '2026-01', '2026-13', 'constructor', '__proto__', 'toString', 'hasOwnProperty', '%', '%20', '%E2%82%AC', '\ud83d', '😀', ...Object.keys(TOOLS), ...Object.keys(SETTINGS), ...Object.keys(METER_PAGES), 'historique-', ...Object.keys(HISTORY_PAGES), 'confort', 'confort-', ...Object.keys(COMFORT_PAGES), 'jours-', 'journee', 'journee-', '2026-12-02', '2026-02-31', '2024-02-29', '2026-02-29', '-', '1', '5'];

  it('offre de marché (#798) : null, ou des prix dans les bornes que la relecture redonne', () => {
    fuzz('readMarketOffer', (r) => {
      const price = () => (r() < 0.7 ? r() * 0.5 : anyValue(r));
      const raw = r() < 0.3 ? anyValue(r) : { name: randomString(r), week: [price(), price()], weekend: [price(), price()], holidays: r() < 0.5, monthly: r() < 0.7 ? r() * 40 : anyValue(r) };
      const o = readMarketOffer(raw);
      if (o === null) return;
      for (const p of [...o.week, ...o.weekend]) assert(Number.isFinite(p) && p > 0 && p <= 2, `prix ${p}`);
      assert(Number.isFinite(o.monthly) && o.monthly >= 0 && o.monthly <= 200, `abonnement ${o.monthly}`);
      assert(o.name.length > 0 && o.name.length <= 40, `nom de ${o.name.length} caractères`);
      assert(JSON.stringify(readMarketOffer(JSON.parse(JSON.stringify(o)))) === JSON.stringify(o), 'relecture différente');
    });
    fuzz('parseMarketForm', (r) => {
      const s = () => (r() < 0.5 ? pick(r, ['0,21', '0.2', '21', '', '-1', '1e-3', 'NaN', 'Infinity']) : randomString(r));
      const o = parseMarketForm({ name: s(), weekHp: s(), weekHc: s(), weekendHp: s(), weekendHc: s(), holidays: true, monthly: s() });
      assert(typeof o === 'string' ? o.length > 0 : readMarketOffer(o) !== null, 'offre acceptée puis refusée à la relecture');
    });
  });

  it('tarifs CRE (fichier venu du web) : des jours réels et des nombres finis, ou la ligne écartée', () => {
    const heads = [
      'DATE_DEBUT;DATE_FIN;P_SOUSCRITE;PART_FIXE_TTC;PART_VARIABLE_TTC',
      'DATE_DEBUT;DATE_FIN;P_SOUSCRITE;PART_FIXE_TTC;PART_VARIABLE_HC_TTC;PART_VARIABLE_HP_TTC',
      'DATE_DEBUT;DATE_FIN;P_SOUSCRITE;PART_FIXE_TTC;PART_VARIABLE_HCBleu_TTC;PART_VARIABLE_HPBleu_TTC;PART_VARIABLE_HPRouge_TTC',
    ];
    const cell = (r: Rng) => (r() < 0.6 ? pick(r, ['01/02/2025', '31/07/2025', '9', '0,25', '220,1']) : pick(r, ['', '31/02/2025', '2025-02-01', 'n/d', '-1', 'Infinity', ...STRINGS]));
    fuzz('tarifs CRE', (r) => {
      const lines = Array.from({ length: Math.floor(r() * 4) }, () => Array.from({ length: Math.floor(r() * 9) }, () => cell(r)).join(';'));
      const text = r() < 0.05 ? randomString(r) : [pick(r, heads), ...lines].join('\n');
      for (const row of [...parseTrveCsv(text), ...parseTempoCsv(text)]) {
        assert(realDay(row.from) && (row.to === null || realDay(row.to)), `jour ${row.from} ${row.to}`);
        const numbers = 'prices' in row ? [row.kva, row.fixedYear, ...Object.values(row.prices).flat()] : [row.kva, row.fixedYear, row.hc, row.hp];
        assert(numbers.every((x) => Number.isFinite(x) && x >= 0), `nombre ${numbers}`);
      }
    });
  });

  it('routes : null, ou une route connue que routeKey redonne à l\'identique', () => {
    fuzz('parseRoute', (r, n) => {
      const fixed = ['journee-2026-02-31', 'piece-\ud83d', 'piece-a%ED%A0%BD', 'parametres-constructor', 'outils-toString', 'compteur-__proto__', 'piece-%', 'confort-constructor', 'confort-__proto__', 'confort-sondes'];
      const hash = n < fixed.length ? fixed[n] : r() < 0.15 ? randomString(r) : Array.from({ length: 1 + Math.floor(r() * 4) }, () => pick(r, ROUTE_WORDS)).join('');
      const route = parseRoute(hash);
      if (route === null) return;
      if (route.page === 'outil') assert(Object.hasOwn(TOOLS, route.tool), `outil ${route.tool}`);
      if (route.page === 'parametres' && route.section !== null) assert(Object.hasOwn(SETTINGS, route.section), `section ${route.section}`);
      if (route.page === 'usages-detail') assert(Object.hasOwn(METER_PAGES, route.sub), `page ${route.sub}`);
      if (route.page === 'historique-detail') assert(Object.hasOwn(HISTORY_PAGES, route.sub), `page ${route.sub}`);
      if (route.page === 'confort-detail') assert(Object.hasOwn(COMFORT_PAGES, route.sub), `page ${route.sub}`); // #498
      if (route.page === 'historique-detail' && route.day !== undefined) assert(route.sub === 'jours' && new Date(`${route.day}T00:00:00Z`).toISOString().slice(0, 10) === route.day, `jour ${route.day}`);
      if (route.page === 'journee' && route.day !== undefined) assert(new Date(`${route.day}T00:00:00Z`).toISOString().slice(0, 10) === route.day, `journée ${route.day}`); // #771
      const key = routeKey(route); // must not throw (half a UTF-16 pair: encodeURIComponent throws)
      expect(parseRoute(key)).toEqual(route);
    });
  });

  it('invitation : null, ou une adresse https (ou locale) sans identifiants, requête ni autre fragment', () => {
    const PARTS = ['https://', 'http://', 'javascript:', 'data:', 'file:///', 'user:pass@', 'opaland.github.io', 'localhost', '127.0.0.1', 'evil.example', ':8080', '/Netatmo/', '/', '?code=secret', '#cle', '#installer', '@', '%40', '\\', ' '];
    fuzz('inviteUrl', (r) => {
      const href = r() < 0.1 ? randomString(r) : Array.from({ length: 1 + Math.floor(r() * 6) }, () => pick(r, PARTS)).join('');
      const out = inviteUrl(href);
      if (out === null) return;
      const u = new URL(out);
      const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
      assert(u.protocol === 'https:' || (local && u.protocol === 'http:'), `protocole ${u.protocol}`);
      assert(!u.username && !u.password && !u.search && u.hash === INSTALL_HASH, `adresse ${out}`);
    });
  });

  it('cellules CSV : jamais de formule en tête, et untextCell redonne le texte', () => {
    fuzz('textCell', (r) => {
      const s = r() < 0.5 ? pick(r, STRINGS) + randomString(r) : randomString(r);
      const sep = r() < 0.5 ? ',' : ';';
      const cell = textCell(s, sep);
      const inner = cell.startsWith('"') ? cell.slice(1, -1).replace(/""/g, '"') : cell;
      assert(!/^[=+\-@\t\r]/.test(inner), `formule en tête : ${JSON.stringify(inner.slice(0, 20))}`);
      assert(untextCell(inner) === s, 'aller-retour');
    });
  });

  it('notes du collecteur (#406) : plus aucun « (s) » après un mot, le reste intact, sans exception', () => {
    fuzz('agreePlurals', (r) => {
      const words = ['module(s)', 'injoignable(s)', '2', '1', '0', '12 345', 'prise(s)', '(s)', 'mot(x)', ' ', ', ', 'é(s)'];
      const s = r() < 0.5 ? Array.from({ length: 1 + Math.floor(r() * 8) }, () => pick(r, words)).join(' ') : randomString(r);
      const out = agreePlurals(s);
      assert(typeof out === 'string', 'une chaîne');
      assert(!/[\p{L}'’-]\((s|x)\)/u.test(out), `reste un « (s) » : ${JSON.stringify(out.slice(0, 60))}`);
      assert(out.replace(/[sx]/g, '') === s.replace(/[\p{L}'’-]\((s|x)\)/gu, (m) => m.slice(0, -3)).replace(/[sx]/g, ''), 'seuls les « (s) » changent');
    });
  });

  it('facture : null, ou des montants finis et des jours qui existent', () => {
    fuzz('validInvoice', (r) => {
      const raw = r() < 0.3 ? anyValue(r) : { from: pick(r, STRINGS), to: pick(r, STRINGS), amount: anyValue(r), kwh: anyValue(r), subscription: anyValue(r), estimated: anyValue(r) };
      const inv = validInvoice(raw);
      if (inv === null) return;
      assert(realDay(inv.from) && realDay(inv.to) && inv.from <= inv.to, `période ${inv.from} → ${inv.to}`);
      assert(Number.isFinite(inv.amount) && inv.amount >= 0, 'montant');
      assert(inv.kwh === null || (Number.isFinite(inv.kwh) && inv.kwh >= 0), 'kWh');
      assert(typeof inv.subscription === 'boolean' && typeof inv.estimated === 'boolean', 'booléens');
    });
  });

  it('enveloppe chiffrée : refusée par BadEnvelope, jamais une autre exception', () => {
    fuzz('checkEnvelope', (r) => {
      const env = r() < 0.5 ? anyValue(r) : { v: pick(r, [1, 2, '1', null]), kdf: pick(r, ['PBKDF2-SHA256', 'scrypt', 1]), iter: pick(r, NUMBERS), salt: anyValue(r), iv: anyValue(r), ct: anyValue(r) };
      try {
        checkEnvelope(env as never);
      } catch (e) {
        assert(e instanceof BadEnvelope, `exception ${(e as Error).name}`);
      }
    });
  });

  it('#988 : contenu compressé abîmé : une valeur ou BadEnvelope, jamais une autre exception', async () => {
    const key = await crypto.subtle.importKey('raw', new Uint8Array(32), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
    const zip = async (s: string) => new Uint8Array(await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    const texts = ['{"a":1}', '{"a":', '', 'null', '\u0000'];
    await fuzzAsync('decryptEnvelope v2', 200, async (r) => {
      const stream = await zip(pick(r, texts));
      if (r() < 0.4) stream[Math.floor(r() * stream.length)] ^= 1 + Math.floor(r() * 255);
      const pt = new Uint8Array(4 + stream.length + Math.floor(r() * 20));
      new DataView(pt.buffer).setUint32(0, r() < 0.6 ? stream.length : Math.floor(r() * 2 ** 32));
      pt.set(stream, 4);
      const plain = r() < 0.1 ? pt.slice(0, Math.floor(r() * 6)) : pt;
      const iv = new Uint8Array(12);
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
      try {
        await decryptEnvelope({ v: 2, kdf: 'PBKDF2-SHA256', iter: 600_000, salt: b64(new Uint8Array(16)), iv: b64(iv), ct: b64(ct) }, key);
      } catch (e) {
        assert(e instanceof BadEnvelope, `exception ${(e as Error).name} : ${(e as Error).message}`);
      }
    });
  });

  it('#139 : note de l’appareil relue avant d’écrire dessus : un booléen, jamais une exception', async () => {
    const key = await crypto.subtle.importKey('raw', new Uint8Array(32), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const B64 = ['', 'AAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '!!!', '=', 'abcd'];
    await fuzzAsync('opensWith', 300, async (r) => {
      const raw = r() < 0.4 ? storedText(r) : JSON.stringify({ iv: r() < 0.5 ? pick(r, B64) : anyValue(r), ct: r() < 0.5 ? pick(r, B64) : anyValue(r) });
      const ok = await opensWith(r() < 0.1 ? null : raw, key);
      assert(typeof ok === 'boolean', `résultat ${String(ok)}`);
    });
  });

  it('#139 : enveloppe et keyinfo.json Argon2id : acceptées seulement dans les bornes, sinon BadEnvelope', () => {
    const M = [ARGON2_MIN.m, ARGON2_MAX.m, ARGON2_MIN.m - 1, ARGON2_MAX.m + 1, 1024, 2 ** 31, -1, NaN, '65536', true, null];
    const T = [ARGON2_MIN.t, ARGON2_MAX.t, 1, 0, 11, 2.5, '2', null];
    const P = [1, 2, 0, '1', true, null];
    const within = (o: { m?: unknown; t?: unknown; p?: unknown }) =>
      Number.isInteger(o.m) && (o.m as number) >= ARGON2_MIN.m && (o.m as number) <= ARGON2_MAX.m && Number.isInteger(o.t) && (o.t as number) >= ARGON2_MIN.t && (o.t as number) <= ARGON2_MAX.t && o.p === 1;
    fuzz('checkKeyInfo', (r) => {
      const fields = { m: pick(r, M), t: pick(r, T), p: pick(r, P) };
      const env = { v: 1, kdf: 'Argon2id', ...fields, salt: 'AAAA', iv: 'AAAA', ct: 'AAAA' };
      const info = r() < 0.2 ? anyValue(r) : { v: pick(r, [2, 2, 2, 1, 3, '2', undefined]), kdf: pick(r, ['Argon2id', 'Argon2id', 'PBKDF2-SHA256', 'argon2id']), salt: pick(r, ['AAAA', 1, null]), ...fields, iter: pick(r, NUMBERS) };
      for (const [check, value] of [[checkEnvelope, env], [checkKeyInfo, info]] as const) {
        let ok = true;
        try {
          (check as (x: unknown) => void)(value);
        } catch (e) {
          assert(e instanceof BadEnvelope, `exception ${(e as Error).name}`);
          ok = false;
        }
        if (ok && value === env) assert(within(fields), `Argon2id hors bornes accepté : ${JSON.stringify(fields)}`);
        if (ok && value === info && (info as { v?: unknown }).v === 2) assert(within(fields), `keyinfo Argon2id hors bornes accepté : ${JSON.stringify(fields)}`);
      }
    });
  });

  it('note privée illisible (autre clé, texte forgé) : la valeur de repli, sans exception', async () => {
    const key = await crypto.subtle.importKey('raw', new Uint8Array(32), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const B64 = ['', 'AAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '!!!', '=', 'abcd'];
    await fuzzAsync('loadNote', CASES, async (r) => {
      const raw = r() < 0.5 ? storedText(r) : JSON.stringify({ iv: r() < 0.5 ? pick(r, B64) : anyValue(r), ct: r() < 0.5 ? pick(r, B64) : anyValue(r) });
      vi.stubGlobal('localStorage', storageWith(raw));
      const fallback: object = { repli: true };
      const v = await loadNote<object>('fuzz', 'demo', key, () => ({ lu: true }), fallback);
      assert(v === fallback, 'une note forgée a été lue');
    });
  });
});

describe('#1194 fuzz : fichier de saisies', () => {
  afterEach(() => vi.unstubAllGlobals());
  /** carried.ts holds app.ts: a page and a storage first. */
  const load = async () => {
    vi.stubGlobal('document', { baseURI: 'https://exemple.github.io/', getElementById: () => null });
    vi.stubGlobal('localStorage', storageWith(null));
    vi.resetModules();
    return import('./carried');
  };

  it('contenu déchiffré quelconque : une erreur en français, ou des saisies connues que leur lecteur redonne à l’identique', async () => {
    const { CARRIED, readContent, same } = await load();
    const places = new Map(CARRIED.flatMap((i) => i.places.map((p) => [p.name, p] as const)));
    const names = [...places.keys(), 'remembered', 'push', 'state', '__proto__', 'constructor'];
    // true values too, sometimes with a damaged entry beside: garbage alone is hardly ever read
    const day = '2026-01-10';
    const lists: Record<string, (more: unknown[]) => unknown> = {
      invoices: (more) => [{ from: day, to: day, amount: 1, kwh: null, subscription: true, estimated: false }, ...more],
      shutters: (more) => [day, ...more],
      absences: (more) => ({ added: [{ from: day, to: day }, ...more], dismissed: [], earlier: [] }),
      'wood-draft': (more) => ({ purchases: [{ day, steres: 3, species: 'chene', moisture: 20, price: 240 }, ...more] }),
      'stopped-draft': (more) => [{ room: 'r', from: day, reason: 'poele', label: '' }, ...more],
    };
    let read = 0;
    let partial = 0;
    fuzz('readContent', (r) => {
      const saisies: Record<string, unknown> = {};
      for (const n of names) if (r() < 0.4) Object.defineProperty(saisies, n, { value: anyValue(r), enumerable: true, configurable: true, writable: true });
      const damaged = new Set<string>();
      for (const [n, make] of Object.entries(lists)) {
        if (r() < 0.5) continue;
        if (r() < 0.4) damaged.add(n);
        saisies[n] = make(damaged.has(n) ? [pick(r, [null, 'x', 7, {}, { day: '2026-02-30' }])] : []);
      }
      const shape = r();
      const v = shape < 0.2 ? anyValue(r) : { source: r() < 0.9 ? 'data' : anyValue(r), made: anyValue(r), saisies: shape < 0.9 ? saisies : anyValue(r) };
      const out = readContent(v, 'data');
      notPolluted();
      if ('error' in out) return assert(isStr(out.error) && out.error.length > 10, 'erreur sans raison');
      assert(out.made === null || realDay(out.made), `date ${out.made}`);
      assert(Number.isInteger(out.skipped) && out.skipped >= 0, `écartées ${out.skipped}`);
      for (const id of out.partial.keys()) assert(out.items.has(id), `${id} lu en partie, mais absent`);
      for (const [id, values] of out.items) {
        if (id in lists && saisies === (v as { saisies?: unknown }).saisies && JSON.stringify(saisies[id]).includes('2026-01-10')) {
          assert(out.partial.has(id) === damaged.has(id), `${id} : perte ${damaged.has(id) ? 'tue' : 'inventée'}`);
          partial += +damaged.has(id);
        }
        const item = CARRIED.find((i) => i.id === id)!;
        assert(item && same(Object.keys(values), item.places.map((p) => p.name)), `saisie ${id}`);
        assert(Object.values(values).some((x) => x !== null), `${id} vide`);
        const n = item.count?.of(values) ?? 0;
        assert(Number.isInteger(n) && n >= 0, `${id} : ${n} entrées`);
        for (const [k, x] of Object.entries(values)) {
          if (x === null) continue;
          read++;
          // what is written, then read back, is what was shown
          assert(same(places.get(k)!.read(JSON.parse(JSON.stringify(x))), x), `${k} : relu autrement`);
        }
      }
    });
    assert(read > 1000 && partial > 100, `trop peu de saisies lues (${read}, dont ${partial} en partie) : la passe ne prouve rien`);
  });

  it('texte quelconque, ou enveloppe forgée : une erreur en français, jamais une exception', async () => {
    const { FORMAT, openFile } = await load();
    const key = await crypto.subtle.importKey('raw', new Uint8Array(32), 'AES-GCM', false, ['encrypt', 'decrypt']);
    let asked = 0;
    await fuzzAsync('openFile', CASES, async (r) => {
      const n = () => (r() < 0.8 ? pick(r, [2, 3, 10, 11, 65_536, 262_144, 262_145, 599_999, 600_000, 2_000_000, 2_000_001]) : anyValue(r));
      const salt = r() < 0.8 ? 'c2VsLWZpY3RpZi0xMjM0IQ==' : anyValue(r);
      const keyinfo = pick(r, [() => anyValue(r), () => ({ salt, iter: n() }), () => ({ v: 2, kdf: 'Argon2id', salt, m: n(), t: pick(r, [1, 2, 10, 11, 1e9, anyValue(r)]), p: pick(r, [1, 1, 2, 'x']) })])();
      const text = r() < 0.2 ? (storedText(r) ?? '') : (JSON.stringify({ format: r() < 0.9 ? FORMAT : anyValue(r), keyinfo, iv: r() < 0.7 ? 'AAAAAAAAAAAAAAAA' : anyValue(r), ct: r() < 0.5 ? 'AAAA' : anyValue(r) }) ?? '');
      const out = await openFile(text, { source: 'data', key });
      if ('error' in out) return assert(out.error.length > 10, 'erreur sans raison');
      // the passphrase of that day is asked: only for a derivation this device can bear
      assert('derivation' in out, 'un fichier forgé a été lu');
      asked++;
      const d = out.derivation as { salt: string; iter?: number; m?: number; t?: number; p?: number };
      assert(d.salt.length >= 11 && d.salt.length <= 88, `sel de ${d.salt.length} caractères`);
      assert(d.iter !== undefined ? d.iter >= 600_000 && d.iter <= 2_000_000 : d.m! >= 65_536 && d.m! <= 262_144 && d.t! >= 2 && d.t! <= 10 && d.p === 1, `dérivation ${JSON.stringify(d)}`);
    });
    assert(asked > 20, `trop peu de dérivations acceptées (${asked}) : la passe ne prouve rien`);
  });
});

describe('#532 fuzz : rapport d’audit ouvert depuis un fichier', () => {
  it('une erreur en français, ou un rapport aux champs typés et bornés', () => {
    const base = auditFixture as unknown as Record<string, unknown>;
    const FIELDS = ['kind', 'v', 'made', 'last', 'timezone', 'checks', 'thresholds', 'findings'];
    fuzz('parseAuditReport', (r) => {
      let raw: unknown;
      if (r() < 0.2) raw = anyValue(r);
      else {
        const o: Record<string, unknown> = { ...base };
        for (let i = Math.floor(r() * 3); i > 0; i--) {
          const k = pick(r, [...FIELDS, '__proto__', 'constructor']);
          const v = k === 'checks' || k === 'findings' ? [...(Array.isArray(base[k]) ? (base[k] as unknown[]) : []), anyValue(r), { ...pick(r, (base.findings as Record<string, unknown>[]) ?? [{}]), [pick(r, ['day', 'value', 'text', 'code', 'room'])]: anyValue(r) }] : anyValue(r);
          Object.defineProperty(o, k, { value: v, enumerable: true, configurable: true, writable: true });
        }
        raw = o;
      }
      let rep;
      try {
        rep = parseAuditReport(raw);
      } catch (err) {
        notPolluted();
        return assert(err instanceof Error && /[a-zé]/.test(err.message), 'message');
      }
      notPolluted();
      assert(realDay(rep.made), 'date du rapport');
      const codes = new Set(rep.checks.map((c) => c.code));
      for (const c of rep.checks) assert(isStr(c.title) && Number.isFinite(c.count) && c.count >= 0 && Number.isFinite(c.shown), 'contrôle');
      for (const f of rep.findings) {
        assert(codes.has(f.code) && isStr(f.text) && f.text.length <= 600, 'cas');
        assert(f.day === undefined || realDay(f.day), 'jour');
        assert(f.value === undefined || Number.isFinite(f.value), 'valeur');
      }
    });
  });
});

describe('#204 #356 fuzz : localisation et profil solaire', () => {
  const roof = (r: Rng) => ({ name: anyValue(r), azimuth: pick(r, NUMBERS), tilt: pick(r, NUMBERS), kwc: pick(r, NUMBERS), loss: pick(r, NUMBERS) });
  const CONTROL = /[\u0000-\u001f\u007f]/;
  it('localisation : null, ou des coordonnées et des toits bornés, relus à l’identique', () => {
    fuzz('parseLocation', (r) => {
      const raw =
        r() < 0.3
          ? anyValue(r)
          : {
              v: r() < 0.8 ? 1 : anyValue(r),
              lat: pick(r, NUMBERS),
              lon: pick(r, NUMBERS),
              precision: r() < 0.7 ? pick(r, [1, 2, 3]) : anyValue(r),
              commune: r() < 0.5 ? pick(r, STRINGS) : anyValue(r),
              roofs: r() < 0.8 ? Array.from({ length: Math.floor(r() * 8) }, () => roof(r)) : anyValue(r),
            };
      const l = parseLocation(raw);
      notPolluted();
      if (l === null) return;
      assert(Math.abs(l.lat) <= 90 && Math.abs(l.lon) <= 180, 'coordonnées');
      assert([1, 2, 3].includes(l.precision), 'précision');
      assert(isStr(l.commune) && Array.from(l.commune).length <= 60 && !CONTROL.test(l.commune), 'commune');
      assert(l.roofs.length >= 1 && l.roofs.length <= MAX_ROOFS, 'toits');
      for (const t of l.roofs)
        assert(t.name.length > 0 && !CONTROL.test(t.name) && t.azimuth >= 0 && t.azimuth < 360 && t.tilt >= 0 && t.tilt <= 90 && t.kwc > 0 && t.kwc <= 36 && t.loss >= 0 && t.loss <= 60, 'toit hors bornes');
      assert(JSON.stringify(parseLocation(JSON.parse(JSON.stringify(l)))) === JSON.stringify(l), 'relecture différente');
    });
  });
  it('#462 brouillon de localisation relu : null, ou des champs texte bornés, un à six toits, relus à l’identique', () => {
    fuzz('parseLocationDraft', (r) => {
      const raw =
        r() < 0.3
          ? anyValue(r)
          : {
              commune: anyValue(r),
              lat: r() < 0.5 ? pick(r, STRINGS) : anyValue(r),
              lon: r() < 0.5 ? pick(r, STRINGS) : anyValue(r),
              precision: r() < 0.5 ? pick(r, ['1', '2', '3', 3, '4', '__proto__']) : anyValue(r),
              roofs: r() < 0.8 ? Array.from({ length: Math.floor(r() * 9) }, () => (r() < 0.8 ? roof(r) : anyValue(r))) : anyValue(r),
            };
      const t = parseLocationDraft(raw);
      notPolluted();
      if (t === null) return;
      assert(['1', '2', '3'].includes(t.precision), 'précision');
      for (const s of [t.commune, t.lat, t.lon]) assert(isStr(s) && Array.from(s).length <= 60, 'champ');
      assert(t.roofs.length >= 1 && t.roofs.length <= MAX_ROOFS, 'toits');
      for (const x of t.roofs) {
        assert(Object.keys(x).join() === ROOF_FIELDS.join(), 'champs du toit');
        for (const k of ROOF_FIELDS) assert(isStr(x[k]) && Array.from(x[k]).length <= 40, k);
      }
      assert(JSON.stringify(parseLocationDraft(JSON.parse(JSON.stringify(t)))) === JSON.stringify(t), 'relecture différente');
    });
  });
  it('document solaire déchiffré : null ou des heures bornées, jamais d’exception', () => {
    fuzz('parseSolarDoc', (r) => {
      const hours: Record<string, unknown> = {};
      if (r() < 0.5)
        for (let i = 0; i < 310; i++) hours[`${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + Math.floor(i / 12)).padStart(2, '0')}`] = r() < 0.98 ? new Array(24).fill(pick(r, NUMBERS)) : anyValue(r);
      const doc = parseSolarDoc(r() < 0.3 ? anyValue(r) : { source: pick(r, ['pvgis', 'import', 'demo', 'x', '__proto__']), year: anyValue(r), roofs: [{ name: anyValue(r), kwc: pick(r, NUMBERS), hours: r() < 0.7 ? hours : anyValue(r) }] });
      notPolluted();
      if (!doc) return;
      for (const t of doc.roofs) for (const row of Object.values(t.hours)) assert(row.length === 24 && row.every((x) => Number.isFinite(x) && x >= 0 && x <= 1500), 'heure hors bornes');
    });
  });
  it('fichier PVGIS : une erreur en français ou un profil fini, sans les coordonnées', () => {
    fuzz('parsePvgisFile', (r) => {
      const lines = Array.from({ length: Math.floor(r() * 30) }, () =>
        r() < 0.5 ? `2023${pick(r, ['0101', '0229', '1301', '0621'])}:${pick(r, ['00', '12', '24', '99'])}10,${pick(r, NUMBERS)},0` : randomString(r),
      );
      const text = r() < 0.2 ? anyValue(r) : r() < 0.5 ? storedText(r) : ['Latitude (decimal degrees):\t45.76', `Nominal power of the PV system (c-Si) (kWp):\t${pick(r, NUMBERS)}`, ...lines].join('\n');
      const out = parsePvgisFile(text);
      notPolluted();
      if ('error' in out) return assert(isStr(out.error) && out.error.length > 0, 'message');
      assert(!JSON.stringify(out).includes('45.76'), 'coordonnée gardée');
      for (const row of Object.values(out.roof.hours)) assert(row.every((x) => Number.isFinite(x) && x >= 0), 'heure');
    });
  });
  it('hypothèses du simulateur : chaque champ null ou dans ses bornes', () => {
    fuzz('parseSolarInputs', (r) => {
      const v = parseSolarInputs(r() < 0.3 ? anyValue(r) : Object.fromEntries(INPUT_FIELDS.map(([k]) => [k, r() < 0.5 ? pick(r, NUMBERS) : anyValue(r)])));
      notPolluted();
      for (const [k, , min, max] of INPUT_FIELDS) {
        const x = v[k];
        assert(x === null || (Number.isFinite(x) && x >= min && x <= max), k);
      }
      assert(Object.keys(v).length === INPUT_FIELDS.length, 'clé en trop');
    });
  });
  it('#453 hypothèses du chauffe-eau thermodynamique : chaque champ null ou dans ses bornes', () => {
    fuzz('parseHotWaterInputs', (r) => {
      const v = parseHotWaterInputs(r() < 0.3 ? anyValue(r) : Object.fromEntries(HW_FIELDS.map(([k]) => [k, r() < 0.5 ? pick(r, NUMBERS) : anyValue(r)])));
      notPolluted();
      for (const [k, , min, max] of HW_FIELDS) {
        const x = v[k];
        assert(x === null || (Number.isFinite(x) && x >= min && x <= max), k);
      }
      assert(Object.keys(v).length === HW_FIELDS.length, 'clé en trop');
    });
  });
  it('#753 texte de l’IA relié aux pièces : le texte entier, aucune balise hors des siennes, des liens de l’appli seulement', () => {
    const WORDS = ['Salon', 'salle de bain', 'Chambre', 'Chambre enfant', 'planning', 'relance', 'Pièce A', '**', '*', '<a href="x">', '"', '\uE000', '\uE0010\uE001', '\n', '- ', '## ', 'javascript:'];
    fuzz('insightLinks', (r) => {
      const rooms = Array.from({ length: Math.floor(r() * 5) }, (_, i) => ({ id: r() < 0.7 ? `r-${i}` : String(pick(r, STRINGS)), name: r() < 0.6 ? pick(r, WORDS) : randomString(r), category: pick(r, ['heating', 'water_heater', 'ignore']) }));
      const pseudonyms = r() < 0.5 ? { 'Pièce A': r() < 0.5 ? pick(r, WORDS) : randomString(r) } : undefined;
      const targets = insightTargets(rooms, pseudonyms);
      const text = Array.from({ length: Math.floor(r() * 12) }, () => (r() < 0.6 ? pick(r, WORDS) : randomString(r))).join(r() < 0.5 ? ' ' : '');
      const split = linkSplitter(targets);
      const parts = split(text);
      assert(parts.map((p) => (typeof p === 'string' ? p : p.text)).join('') === text, 'texte changé');
      const out = renderMarkdown(text, 3, split);
      const rest = out.replace(/<\/?(p|ul|li|strong|em|h[3-6])>|<a class="link" href="#(piece-[^"<>&]*|outils-plannings)">|<\/a>/g, '');
      assert(!/[<>"\uE000\uE001]/.test(rest), `balise ou marque hors des siennes : ${rest.slice(0, 80)}`);
    });
  }, 30_000); // one case-insensitive Unicode pattern compiled per case: ≈ 2,5 s alone, more under the porte's load
});

describe('#359 défauts trouvés par le fuzz, gardés comme exemples', () => {
  it('une route « constructor » ou « hasOwnProperty » est inconnue', () => {
    for (const h of ['#parametres-constructor', '#outils-toString', '#compteur-hasOwnProperty', '#compteur-__proto__', '#usages-__proto__']) expect(parseRoute(h)).toBeNull();
    expect(parseRoute('#piece-\ud83d')).toBeNull();
  });
  it('une facture du 30 février est refusée', () => {
    const ok = { from: '2026-01-01', to: '2026-01-31', amount: 80 };
    expect(validInvoice(ok)).not.toBeNull();
    expect(validInvoice({ ...ok, to: '2026-02-30' })).toBeNull();
    expect(validInvoice({ ...ok, from: '2026-13-01' })).toBeNull();
  });
  it("une raison d'arrêt « constructor » devient « autre »", () => {
    expect(parseStopped([{ room: 'r1', from: '2026-01-01', reason: 'constructor' }])[0].reason).toBe('autre');
  });
  it("le brouillon de l'alerte froid ne reprend pas un nombre de jours en texte", () => {
    expect(parseColdDraft({ threshold: 14, days: '2', rooms: ['r1'] })?.days).toBe(1);
    expect(parseColdDraft({ threshold: 14, days: 3, rooms: ['r1', 'r1', 5] })).toEqual({ threshold: 14, days: 3, rooms: ['r1'] });
  });
  it("un seuil d'alerte froid en objet (« toString » à soi) ne fait pas planter la lecture", () => {
    expect(parseColdConfig({ threshold: { toString: 1 }, rooms: ['r1'] })).toBeNull();
    expect(parseColdConfig({ threshold: '14', rooms: ['r1'] })).toEqual({ threshold: 14, days: 1, rooms: ['r1'] });
  });
});
