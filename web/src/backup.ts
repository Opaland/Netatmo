// S-1.15: one-file backup of every encrypted document, still encrypted.
// The bundle is built from the files as served (the envelopes), never from decrypted
// content: it can be stored anywhere, and restored with `python -m collector restore-backup`.
import { downloadBlob } from './download';
import type { Meta } from './aggregate';
import { type FineKind, partNames } from './month-files';
import { type Envelope, type KeyInfo, envelopeFields, keyInfoFields } from './crypto';
import { isFromCache } from './sw-cache-mark';

export const BACKUP_FORMAT = 'intuis-history-backup/1';

export interface Bundle {
  format: typeof BACKUP_FORMAT;
  created: string;
  keyinfo: KeyInfo;
  files: Record<string, Envelope>;
}

// #701: has_meross is written by the collector when meross.enc.json holds days (the app reads it in #702).
type BackupMeta = Meta & { station_hourly_years?: number[]; linky_curve_years?: number[]; has_meross?: boolean; has_day_notes?: boolean; has_appliance_note?: boolean; has_bilan?: boolean; has_ia_questions?: boolean; has_solar?: boolean };

/**
 * Every encrypted document the meta knows about. The Netatmo refresh token is left out on purpose.
 * #840: held in step with the documents described by collector/storage.py (backup-names.test.ts):
 * volets.enc.json was missing, and the NAS readings it holds are given back by no API.
 */
export function backupNames(meta: BackupMeta): string[] {
  const fine = (list: number[] | undefined, kind: FineKind) => (list ?? []).flatMap((y) => partNames(meta, kind, y));
  return [
    'meta',
    'weather',
    'linky',
    'station',
    'insights',
    'shelly',
    'ha',
    'devices',
    'volets', // #200, #840: the shutters read by the NAS; no flag in the meta, absent = 404, skipped (as loadVolets)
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
    ...((meta.room30_years ?? []).length ? ['room30'] : []), // S-1.26: progress of the 30-min history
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

export const backupFileName = (d = new Date()) =>
  `sauvegarde-energie-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;

/** Browser side: fetch the encrypted files of `source` and save the bundle. */
export async function downloadBackup(source: string, openMeta: (env: Envelope) => Promise<BackupMeta>): Promise<number> {
  // #1190: on a slow network the service worker answers with its copy (#1164): beside files read from
  // the network, it may be older than them (even sealed with another key). All from the copy (offline): kept.
  const read = { copy: 0, network: 0 };
  const fetchJson = async (name: string) => {
    const resp = await fetch(`${source}/${name}`, { cache: 'no-cache' });
    if (resp.status === 404 || (resp.headers.get('content-type') ?? '').includes('text/html')) return null;
    if (!resp.ok) throw new Error(`${name} : HTTP ${resp.status}`);
    read[isFromCache(resp) ? 'copy' : 'network']++;
    return resp.json();
  };
  // #988: the meta as published now, not as read at the unlock (a month may be new since): the list
  // of files comes from the very envelope that is saved.
  const envelope = await fetchJson('meta.enc.json');
  if (!envelope) throw new Error('meta.enc.json introuvable');
  const meta = await openMeta(envelope as Envelope);
  const bundle = await buildBundle(async (name) => (name === 'meta.enc.json' ? envelope : fetchJson(name)), meta);
  if (read.copy && read.network) throw new Error('réseau trop lent, une partie des fichiers vient d’une copie plus ancienne. Réessayez dans un instant.');
  const blob = new Blob([JSON.stringify(bundle)], { type: 'application/json' });
  downloadBlob(blob, backupFileName());
  return Object.keys(bundle.files).length;
}
