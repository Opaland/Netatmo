// #750: « jeton à renouveler », one alert for État des données and ⚙ Sources de données (the
// Accueil says it as a row of « À faire », D140). Which sources: `toRenew` (freshness.ts, the collector's rule); from the alert to the
// field to fill: the link to ⚙ Sources, then « Aller au champ », which shows the field and gives
// it the focus (3 gestures at most from the pill).
import { type TokenState, daysLeft, toRenew } from '../freshness';
import { alertHtml } from '../components';
import { dayShort } from '../glossary';
import { GROUPS } from '../settings';
import { SOURCE_NAME } from '../source-names';
import { escapeHtml as esc } from '../charts';

/**
 * The secret to type again for each source whose token can expire or be refused (S-1.12). A source
 * without an entry gets the link to the page only (#752: Meross has its fields since then).
 */
export const RENEW_FIELD: Record<string, string> = {
  intuis: 'INTUIS_PASSWORD',
  linky: 'ENEDIS_TOKEN',
  netatmo: 'NETATMO_REFRESH_TOKEN',
  shelly: 'SHELLY_AUTH_KEY',
  meross: 'MEROSS_PASSWORD',
  ia: 'ANTHROPIC_API_KEY',
};

const fieldLabel = (name: string) => GROUPS.flatMap((g) => g.fields).find((f) => f.name === name)?.label ?? name;

type Source = TokenState & { ok?: string; error?: string; refused_since?: string; expires_estimated?: boolean };

/** « Linky : refusé depuis le 8 nov. », « analyse IA : expire le 1er déc. (date estimée) ». */
export function renewLine(name: string, s: Source, today: string): string {
  const who = SOURCE_NAME[name] ?? name;
  const cap = who.charAt(0).toUpperCase() + who.slice(1);
  const refused = s.refused_since ?? s.error; // #1175: the first refusal; before it, only the last failure was kept
  if (s.auth_expired) return `${cap} : refusé par la source${refused && /^\d{4}-\d{2}-\d{2}/.test(refused) ? ` depuis le ${dayShort(refused.slice(0, 10))}` : ''}`;
  const left = daysLeft(s, today) ?? 0;
  const est = s.expires_estimated ? ' (date estimée)' : '';
  return `${cap} : ${left < 0 ? `expiré depuis le ${dayShort(s.expires!)}` : left === 0 ? "expire aujourd'hui" : `expire le ${dayShort(s.expires!)}`}${est}`;
}

/** D140: the sentence of each token to renew, for « À faire » on the Accueil. */
export const renewLines = (sources: Record<string, Source> | undefined, today: string): string[] => toRenew(sources, today).map((n) => renewLine(n, sources![n], today));

/**
 * The alert. `where`: « etat » links to ⚙ Sources de données; « sources » (on that
 * page) offers « Aller au champ » for each source with a field; `heading` replaces the title
 * (État des données: the pill's words). Empty when nothing is to renew.
 */
export function renewAlert(sources: Record<string, Source> | undefined, today: string, where: 'etat' | 'sources', loggedIn = false, heading = ''): string {
  const names = toRenew(sources, today);
  if (!names.length) return '';
  const title = heading || (names.length > 1 ? `${names.length} jetons à renouveler` : 'Jeton à renouveler');
  const items = names
    .map((n) => {
      const field = RENEW_FIELD[n];
      const go =
        where === 'sources' && field
          ? ` <button type="button" class="link renew-go" data-renew-field="${esc(field)}">Aller au champ « ${esc(fieldLabel(field))} »</button>`
          : '';
      return `<li>${esc(renewLine(n, sources![n], today))}${go}</li>`;
    })
    .join('');
  const how =
    where === 'sources'
      ? `<p>${loggedIn ? 'Collez le nouveau jeton dans son champ, puis « Chiffrer et enregistrer dans GitHub ».' : 'Connectez-vous d’abord à GitHub (carte 1), puis collez le nouveau jeton dans son champ (carte 2).'}</p>`
      : `<p><a class="renew-go" href="#parametres-sources" data-view="parametres-sources">Renouveler dans Sources de données</a></p>`;
  return alertHtml('warn', `<ul>${items}</ul>${how}`, { id: `renew-${where}` }, title);
}

/** « Aller au champ »: the field shown and focused (its fieldset when the field waits for the GitHub login). */
export function goToField(name: string): boolean {
  const input = document.querySelector<HTMLInputElement>(`#secrets-form input[name="${CSS.escape(name)}"]`);
  if (!input) return false;
  input.closest('details')?.setAttribute('open', ''); // #751: its group is folded by default
  const target: HTMLElement = input.disabled ? input.closest('fieldset') ?? input : input;
  if (target !== input) target.tabIndex = -1;
  input.scrollIntoView({ block: 'center' });
  target.focus({ preventScroll: true });
  return true;
}
