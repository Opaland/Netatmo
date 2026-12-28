// The other half of « Nouvelle version disponible » (pwa.ts): once the new version runs, say which
// one it is, with the way to what is new (Paramètres → À propos, version.ts). Said once per version,
// never on a first visit.
import { lsKey } from './scope';

const KEY = lsKey('seen-version');

/** True when this device ran another version before `current`; `current` is then remembered. */
export function seenVersionNotice(store: Pick<Storage, 'getItem' | 'setItem'>, current: string): boolean {
  try {
    const seen = store.getItem(KEY);
    if (seen !== current) store.setItem(KEY, current);
    return seen !== null && seen !== current;
  } catch {
    return false; // storage refused: nothing to compare with
  }
}

export function showVersionNotice(version: string, doc: Document = document) {
  const box = doc.createElement('div');
  box.id = 'version-banner';
  box.className = 'update-banner';
  box.setAttribute('role', 'status');
  const p = doc.createElement('p');
  const strong = doc.createElement('strong');
  strong.textContent = `Application mise à jour en version ${version}. `;
  const a = doc.createElement('a');
  a.href = '#parametres-apropos';
  a.textContent = 'Voir les nouveautés';
  p.append(strong, a);
  const b = doc.createElement('button');
  b.type = 'button';
  b.className = 'btn';
  b.textContent = 'Fermer';
  b.addEventListener('click', () => box.remove());
  box.append(p, b);
  doc.body.insertBefore(box, doc.getElementById('app'));
}
