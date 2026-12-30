// Unlock screen (passphrase or demo) and loading skeleton.
import { app, rerender, setDataset } from '../app';
import { disposeAll, escapeHtml as esc } from '../charts';
import { BadEnvelope, INSECURE_DOC, INSECURE_MESSAGE, InsecureContext, WrongPassphrase, insecureContext } from '../crypto';
import { type Dataset, NoData, type Source, forgetKeys, load, rememberKey, unlock } from '../data';
import { html } from '../trusted';
import { INSTALL_HASH, installSteps } from '../invite';
import { clearLockNotice } from '../session';
import { hideUnreadableNotes, showUnreadableNotes } from '../sealed-notes';
import { bindReveal, hideSecrets, revealButton } from '../reveal';
import { alertHtml, formMsg, loadingText, switchField } from '../components';
import { lazyAction } from '../lazy';
import { APP_TITLE } from '../router';
import { unavailable } from '../offline';

/** A file of the site was answered with an error, 404 apart: the site is down, not empty. */
export const siteDown = (status: number) => `Le site ne répond pas correctement (HTTP ${status}) : réessayez dans quelques minutes. Vos données sont intactes.`;

/** Why the data did not open, in words, for the lock screen (the passphrase apart). A dropped request
 * has the browser's own English words (« Failed to fetch », « Load failed », « NetworkError… »). */
export function openError(err: unknown): string {
  if (err instanceof InsecureContext) return ''; // #524: already said by the lock screen itself
  if (err instanceof BadEnvelope) return err.message;
  if (err instanceof NoData) return `Un fichier manque sur le site (${err.message}) : il est peut-être en cours de publication, réessayez dans quelques minutes.`;
  const text = err instanceof Error ? err.message : String(err);
  if (!navigator.onLine) return unavailable('Données');
  if (/ : HTTP \d{3}$/.test(text)) return siteDown(Number(text.slice(-3)));
  if (err instanceof TypeError && /fetch|load failed|network/i.test(text)) return 'Le site n’a pas pu être joint : vérifiez la connexion, puis réessayez. La phrase de passe n’est pas en cause.';
  return `Ouverture impossible : ${text}`;
}

/** `notice`: an information, not an error (S-7.9: key erased by the browser, data intact). */
export function renderLock(message = '', hasRealData = true, notice = '', remember = true) {
  hideUnreadableNotes(); // #139: said again at the next unlock if still there
  disposeAll(app);
  document.title = APP_TITLE; // D100: locked, the tab no longer says which view was open
  // #524: HTTP outside localhost: nothing can be decrypted here, said before anything is typed
  const insecure = insecureContext();
  const off = insecure ? ' disabled' : '';
  app.innerHTML = html`
  <main class="lock">
    <div class="lock-card">
      <img src="icons/icon.svg" alt="" width="64" height="64">
      <h1>Historique énergie</h1>
      <p class="muted">Radiateurs et chauffe-eau Intuitiv / Intuis — vos données restent chiffrées, elles ne sont déchiffrées que sur cet appareil.</p>
      ${notice ? alertHtml('info', esc(notice), { id: 'lock-notice', role: 'status' }) : ''}
      ${insecure ? alertHtml('bad', `${esc(INSECURE_MESSAGE)} <a href="${INSECURE_DOC}" target="_blank" rel="noopener">Copie locale sur le NAS : la marche à suivre</a>.`, { id: 'lock-insecure' }) : ''}
      ${
        hasRealData
          ? `<form id="unlock">
        <label for="pass">Phrase de passe</label>
        <div class="secret-field">
          <input id="pass" type="password" autocomplete="current-password" required autofocus spellcheck="false" autocapitalize="off"${off}>
          ${revealButton('pass')}
        </div>
        ${switchField('Rester connecté sur cet appareil (30 jours au plus)', remember, { id: 'remember' })}
        <button class="primary" type="submit"${off}>Déverrouiller</button>
      </form>`
          : `${alertHtml('info', "Aucune donnée n'a encore été collectée. Suivez l'assistant d'installation (ou le guide d'installation), ou essayez la démo.")}
        <button class="primary" type="button" id="setup-lock">Ouvrir l’assistant d’installation</button>
        <section id="setup-zone" class="setup-lock" hidden></section>`
      }
      ${formMsg(message, { id: 'lock-msg' })}
      <button class="link" id="demo" type="button"${off}>Essayer avec des données de démonstration</button>
      <details class="install-help" id="install-help" ${location.hash === INSTALL_HASH ? 'open' : ''}>
        <summary>Installer l'appli sur ce téléphone</summary>
        ${installSteps()}
      </details>
    </div>
  </main>`;
  const form = document.getElementById('unlock') as HTMLFormElement | null;
  if (form) bindReveal(form); // #335
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideSecrets(e.currentTarget as HTMLFormElement); // #335: masked again as soon as it is sent
    const pass = (document.getElementById('pass') as HTMLInputElement).value;
    const remember = (document.getElementById('remember') as HTMLInputElement).checked;
    await open('data', pass, remember);
  });
  document.getElementById('demo')!.addEventListener('click', () => open('demo', 'demo', false));
  // #40: nothing collected yet: the first-launch assistant, loaded on demand
  const setup = document.getElementById('setup-lock');
  setup?.addEventListener('click', () => {
    const zone = document.getElementById('setup-zone');
    void lazyAction(setup, () => import('./setup'), (m) => {
      if (!zone) return;
      zone.hidden = false;
      setup.remove();
      m.mountSetup(zone, false);
    }, 'Assistant d’installation');
  });
  // #229: on <compte>.github.io, a warning next to « Rester connecté » when this browser also keeps
  // something of another Pages site of the account (loaded on demand, and only there).
  if (form && location.hostname.endsWith('.github.io'))
    import('../origin-traces')
      .then((m) => m.warnNear(document.getElementById('remember')?.closest('label') ?? null, location.hostname))
      .catch((err) => console.error(err)); // A2: never a silent catch
}

/** #254: one unlock at a time (passphrase or demo), the other buttons wait. */
let opening = false;

async function open(source: Source, pass: string, remember: boolean) {
  if (opening) return;
  opening = true;
  // #1138: the choice of the box, read before the screen is redrawn (skeleton, then the lock again)
  const ticked = (document.getElementById('remember') as HTMLInputElement | null)?.checked ?? true;
  for (const el of app.querySelectorAll<HTMLButtonElement | HTMLInputElement>('.lock-card button, .lock-card input')) el.disabled = true;
  app.querySelector('.lock-card')?.setAttribute('aria-busy', 'true');
  // #890: a wait, not an error: said in the muted colour (the lock is drawn again on a failure)
  const msg = document.getElementById('lock-msg')!;
  msg.dataset.wait = '';
  msg.textContent = 'Déchiffrement…';
  let opened: Dataset;
  try {
    // « Rester connecté » unticked: a key kept earlier (its opening failed for another reason than
    // a wrong passphrase) is forgotten now, whatever the outcome of this unlock
    if (!remember && source === 'data') await forgetKeys();
    const key = await unlock(source, pass);
    clearLockNotice(); // #334: unlocked again, the « locked after N min » notice has done its job
    if (remember) await rememberKey(source, key);
    // S-12.3: the install fragment of an invitation has done its job
    if (location.hash === INSTALL_HASH) history.replaceState(null, '', location.pathname + location.search);
    renderLoading();
    opened = await load(source, key);
  } catch (err) {
    renderLock(err instanceof WrongPassphrase ? 'Phrase de passe incorrecte.' : openError(err), true, '', ticked);
    // #1145: `autofocus` only works at page load: the focus goes back to the passphrase
    (document.getElementById('pass') ?? document.getElementById('demo'))?.focus();
    return;
  } finally {
    opening = false;
  }
  showApp(opened);
  showUnreadableNotes(source); // #139: device notes this passphrase cannot open, kept untouched
}

/**
 * #250: install the dataset just opened, then draw the app. A rendering error is a bug, not a
 * lock problem: it gets its own screen (and a console.error), the data stay decrypted until
 * locked. #840: installing it is in the same `try` (the state fixed against the dataset, the
 * hooks of every view): an error there left « Chargement » on screen forever, with nothing said.
 */
export function showApp(opened: Dataset) {
  try {
    setDataset(opened);
    rerender();
  } catch (err) {
    console.error(err);
    renderError(err);
  }
}

/** The app could not be drawn: say so, offer to reload or to lock. */
export function renderError(err: unknown) {
  disposeAll(app);
  app.innerHTML = html`
  <main class="lock">
    <div class="lock-card">
      <h1>Affichage impossible</h1>
      ${alertHtml('bad', `Les données sont bien déchiffrées, mais l'affichage a échoué : ${esc(err instanceof Error ? err.message : String(err))}`)}
      <p class="muted">Rechargez la page ; si l'erreur revient, signalez-la (le détail est dans la console du navigateur).</p>
      <button class="primary" type="button" id="reload">Recharger</button>
    </div>
  </main>`;
  document.getElementById('reload')!.addEventListener('click', () => location.reload());
}

export function renderLoading() {
  disposeAll(app);
  app.innerHTML = html`<div class="skeleton" aria-busy="true" aria-live="polite">
    <span class="sr-only">${loadingText('et déchiffrement des données')}</span>
    <div class="sk sk-title"></div><div class="sk sk-card"></div>
    <div class="kpis"><div class="sk sk-kpi"></div><div class="sk sk-kpi"></div><div class="sk sk-kpi"></div></div>
    <div class="sk sk-chart"></div></div>`;
}
