// The release number, written once in package.json (version.test.ts holds pyproject.toml, the
// lock file and the CHANGELOG to it), and what Paramètres → À propos says when it is opened.
import { version } from '../package.json';

export const APP_VERSION = version;

/** Three short points for the reader, rewritten at each release (from CHANGELOG.md). */
export const WHATS_NEW = [
  'Récupérer l’historique n’efface plus d’anciennes journées du chauffe-eau.',
  'Après une panne chez Intuis ou Linky, les jours manqués sont redemandés.',
  'Les imports Home Assistant gardent votre plan, vos réglages et vos compteurs.',
];

/** Closed by default; the native summary opens it with a click, Enter or Space. */
export const versionCard = () => `<details class="card fold" id="app-version"><summary><h2>Version ${APP_VERSION}</h2> <span class="fold-sub">quoi de neuf</span></summary>
  <ul>${WHATS_NEW.map((point) => `<li>${point}</li>`).join('')}</ul></details>`;
