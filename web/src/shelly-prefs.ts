// S-1.30 (#279): names and roles of the Shelly series (one per plug, one per clamp-meter channel),
// chosen in Paramètres and kept on this device only (names of circuits can say a lot about a
// home: never sent anywhere). A channel marked « arrivée générale » is a control of the whole
// supply, « chauffe-eau » is already counted by Intuis: both stay out of the breakdown of the
// other usages (counting them would add energy twice).
import { sourceKey } from './scope';

export type ShellyRole = '' | 'main' | 'water';

export interface ShellyPrefs {
  names: Record<string, string>;
  roles: Record<string, ShellyRole>;
}

export const shellyKey = (source: string) => sourceKey('intuis-history:shelly', source); // #1163: the demo has its own
export const ROLE_LABEL: Record<ShellyRole, string> = { '': 'usage mesuré', main: 'arrivée générale (contrôle)', water: 'chauffe-eau' };

export function validShellyPrefs(v: unknown): ShellyPrefs {
  const out: ShellyPrefs = { names: {}, roles: {} };
  if (!v || typeof v !== 'object') return out;
  const o = v as Partial<ShellyPrefs>;
  for (const [k, n] of Object.entries(o.names ?? {})) if (typeof n === 'string' && n.trim()) out.names[k] = n.trim().slice(0, 60);
  for (const [k, r] of Object.entries(o.roles ?? {})) if (r === 'main' || r === 'water') out.roles[k] = r;
  return out;
}

export function readShellyPrefs(source: string): ShellyPrefs {
  try {
    return validShellyPrefs(JSON.parse(globalThis.localStorage?.getItem(shellyKey(source)) ?? 'null'));
  } catch {
    return { names: {}, roles: {} };
  }
}

export function writeShellyPrefs(p: ShellyPrefs, source: string): void {
  try {
    globalThis.localStorage?.setItem(shellyKey(source), JSON.stringify(validShellyPrefs(p)));
  } catch {
    /* storage unavailable: the choice lasts for this visit only */
  }
}
