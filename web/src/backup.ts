// S-1.15: one-file backup of every encrypted document, still encrypted.
// The bundle is built from the files as served (the envelopes), never from decrypted
// content: it can be stored anywhere, and restored with `python -m collector restore-backup`.
import { downloadBlob } from './download';
import type { Meta } from './aggregate';
import { type FineKind, partNames } from './month-files';
import { type Envelope, type KeyInfo, WrongPassphrase, envelopeFields, keyInfoFields } from './crypto';
import { isFromCache } from './sw-cache-mark';

export const BACKUP_FORMAT = 'intuis-history-backup/1';

export interface Bundle {
  format: typeof BACKUP_FORMAT;
  created: string;
  keyinfo: KeyInfo;
  files: Record<string, Envelope>;
}

// #701: has_meross is written by the collector when meross.enc.json holds days (the app reads it in #702).
type BackupMeta = Meta & { station_hourly_years?: number[]; linky_curve_years?: number[]; has_meross?: boolean; has_day_notes?: boolean; has_appliance_note?: boolean; has_bilan?: boolean; has_ia_questions?: boolean; has_solar?: boolean; has_station?: boolean; has_shelly?: boolean };

/** The documents asked for without being sure they exist (absent = 404, skipped): their name for the reader,
 * the field of the meta that proves they exist, when there is one, and when they are asked (always, by default). */
const UNSURE: Record<string, { label: string; proof?: (m: BackupMeta) => unknown; asked?: (m: BackupMeta) => boolean }> = {
  weather: { label: 'météo', proof: (m) => m.weather_source },
  linky: { label: 'compteur Linky', proof: (m) => m.has_linky },
  station: { label: 'station Netatmo', proof: (m) => m.has_station },
  insights: { label: 'analyse du mois' },
  shelly: { label: 'prises Shelly', proof: (m) => m.has_shelly },
  ha: { label: 'capteurs Home Assistant', proof: (m) => m.has_ha },
  devices: { label: 'état des appareils' },
  volets: { label: 'volets' }, // #200, #840: the shutters read by the NAS (as loadVolets)
  room30: { label: 'avancement de l’historique à la demi-heure', asked: (m) => !!m.room30_years?.length }, // S-1.26
};

/**
 * Every encrypted document the meta knows about. The Netatmo refresh token is left out on purpose.
 * #840: held in step with the documents described by collector/storage.py (backup-names.test.ts):
 * volets.enc.json was missing, and the NAS readings it holds are given back by no API.
 */
export function backupNames(meta: BackupMeta): string[] {
  const fine = (list: number[] | undefined, kind: FineKind) => (list ?? []).flatMap((y) => partNames(meta, kind, y));
  return [
    'meta',
    ...Object.keys(UNSURE).filter((n) => UNSURE[n].asked?.(meta) ?? true),
    ...(meta.has_roomstate ? ['roomstate'] : []),
    ...(meta.has_solar ? ['solar'] : []), // #356, #840: location and production profile (a PVGIS call to rebuild)
    ...(meta.has_meross ? ['meross'] : []), // #701: the Meross plugs, only once the collection wrote some
    ...(meta.has_day_notes ? ['daynotes'] : []), // #720: the unusual days explained by the AI
    ...(meta.has_appliance_note ? ['electromenager'] : []), // #721: the appliances commented by the AI
    ...(meta.has_bilan ? ['bilan'] : []), // #722: the reviews of the seasons and years written by the AI
    ...(meta.has_ia_questions ? ['questions-ia'] : []), // #727: the answers to the fixed questions of the month
    ...(meta.has_ia_reglages ? ['reglages-ia'] : []), // #792: the proposed changes of the schedule
    ...(meta.has_week_note ? ['semaine'] : []), // #793: « Le mot de la semaine »
    ...(meta.has_tariff_note ? ['tarif'] : []), // #794: what the last change of tariff changes, by the AI
    ...(meta.years ?? []).map(String),
    ...fine(meta.hourly_years, 'hourly'),
    ...fine(meta.station_hourly_years, 'station_h'),
    ...fine(meta.linky_curve_years, 'linky30'),
    ...fine(meta.room30_years, 'room30'),
  ]
    .filter((n) => n !== 'netatmo-token')
    .map((n) => `${n}.enc.json`);
}

const isEnvelope = (o: unknown): o is Envelope =>
  !!o && typeof o === 'object' && typeof (o as Envelope).ct === 'string' && typeof (o as Envelope).iv === 'string';

/**
 * fetchJson(name) returns the parsed file, or null when it does not exist (optional
 * documents such as station or insights). Anything that is not an envelope is refused,
 * so a plaintext file can never end up in the bundle.
 */
export async function buildBundle(
  fetchJson: (name: string) => Promise<unknown | null>,
  meta: BackupMeta,
  created = new Date(),
): Promise<Bundle> {
  const keyinfo = (await fetchJson('keyinfo.json')) as KeyInfo | null;
  if (!keyinfo?.salt) throw new Error('keyinfo.json introuvable');
  const files: Record<string, Envelope> = {};
  for (const name of backupNames(meta)) {
    const doc = await fetchJson(name);
    if (doc === null) continue;
    if (!isEnvelope(doc)) throw new Error(`${name} n'est pas un fichier chiffré`);
    files[name] = envelopeFields(doc); // #139: the fields of its derivation (PBKDF2 or Argon2id)
  }
  return { format: BACKUP_FORMAT, created: created.toISOString(), keyinfo: keyInfoFields(keyinfo), files };
}

/** « sauvegarde-energie-2026-12-30.json »: what it is and the day, nothing of the home. */
export const datedFileName = (what: string, d = new Date()) =>
  `${what}-energie-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;

export const backupFileName = (d = new Date()) => datedFileName('sauvegarde', d);

export interface Saved {
  files: number;
  /** Made from the copies of this device alone (offline). */
  copies: boolean;
  /** Offline, documents without a copy that may not exist either: named, never passed over in silence. */
  without: string[];
}

/** The label of a finished backup, with what it could not check. */
export function savedText({ files, copies, without }: Saved): string {
  const done = `Sauvegarde téléchargée (${files} fichiers)`;
  if (!copies) return done;
  return `${done}, faite hors ligne avec les copies de cet appareil : certaines peuvent être plus anciennes que d’autres.${
    without.length ? ` Sans copie, ou inexistants : ${without.join(', ')}.` : ''
  } Refaites-la une fois en ligne.`;
}

const kdfOf = ({ kdf, iter, m, t, p, salt }: Partial<Envelope>) => JSON.stringify([kdf ?? 'PBKDF2-SHA256', iter, m, t, p, salt]);

/** Browser side: fetch the encrypted files of `source` and save the bundle. */
export async function downloadBackup(source: string, open: (env: Envelope) => Promise<unknown>): Promise<Saved> {
  // #1190: on a slow network the service worker answers with its copy (#1164): beside files read from
  // the network, it may be older than them (even sealed with another key). All from the copy (offline): kept.
  const read = { copy: 0, network: 0 };
  const without: string[] = [];
  let sure: BackupMeta | null = null; // the meta, once read
  /** The document when nothing proves that it exists: the one rule, offline and online. */
  const mayLack = (name: string) => {
    const doc = UNSURE[name.replace(/\.enc\.json$/, '')];
    return doc && sure && !doc.proof?.(sure) ? doc : null;
  };
  const fetchJson = async (name: string) => {
    let resp: Response;
    try {
      resp = await fetch(`${source}/${name}`, { cache: 'no-cache' });
    } catch {
      // #1190: offline, a document that does not exist fails like one never kept (a 404 is not cached)
      const doc = mayLack(name);
      if (!doc) throw new Error(`réseau absent, et ${name} n’est pas gardé sur cet appareil. Réessayez une fois en ligne.`);
      without.push(doc.label);
      return null;
    }
    if (resp.status === 404 || (resp.headers.get('content-type') ?? '').includes('text/html')) {
      // announced by the meta: missing, the backup would be said whole without it (a publication half done)
      if (sure && !mayLack(name)) throw new Error(`${name} est annoncé mais absent du site : une publication est peut-être en cours. Réessayez dans quelques minutes.`);
      return null;
    }
    if (!resp.ok) throw new Error(`${name} : HTTP ${resp.status}`);
    read[isFromCache(resp) ? 'copy' : 'network']++;
    return resp.json();
  };
  // #988: the meta as published now, not as read at the unlock (a month may be new since): the list
  // of files comes from the very envelope that is saved.
  const envelope = await fetchJson('meta.enc.json');
  if (!envelope) throw new Error('meta.enc.json introuvable');
  const meta = (await open(envelope as Envelope).catch((err: unknown) => {
    if (!(err instanceof WrongPassphrase)) throw err;
    throw new Error('la phrase de passe des données a changé. Verrouillez l’application, rouvrez-la avec la nouvelle phrase, puis recommencez.');
  })) as BackupMeta;
  sure = meta;
  const bundle = await buildBundle(async (name) => (name === 'meta.enc.json' ? envelope : fetchJson(name)), meta);
  if (read.network && (read.copy || without.length)) throw new Error('réseau trop lent, une partie des fichiers vient d’une copie plus ancienne. Réessayez dans un instant.');
  // #1190: copies kept before and after a change of passphrase: one backup, two keys, refused whole by
  // the restore (collector/backup.py). Checked with the same two rules: the key, and the keyinfo.
  for (const [name, env] of Object.entries(bundle.files)) {
    const opens = kdfOf(env) === kdfOf(bundle.keyinfo) && (await open(env).then(() => true, (err: unknown) => {
      if (err instanceof WrongPassphrase) return false;
      throw err;
    }));
    if (!opens) throw new Error(`${name} ne s’ouvre pas avec la phrase de passe en cours (${read.copy ? 'copie gardée avant un changement de phrase ?' : 'phrase changée depuis, ou fichier abîmé ?'}) : la sauvegarde serait refusée à la restauration. ${read.copy ? 'Réessayez une fois en ligne.' : 'Rechargez l’application, puis réessayez.'}`);
  }
  const blob = new Blob([JSON.stringify(bundle)], { type: 'application/json' });
  downloadBlob(blob, backupFileName());
  return { files: Object.keys(bundle.files).length, copies: !read.network, without };
}
