// #800: ⚙ Objectifs et alertes → « Notifications sur cet appareil » (lazy module).
// The alerts of the nightly collection (the public issues of README « Alertes ») also arrive on
// this device as Web Push notifications, with a badge on the app's icon. The rules are in
// ../push.ts, the worker's part in public/sw-push.js; the collection sends (collector/push.py).
//
// What is written: this device's subscription (its address at its browser's push service, its
// keys, its own VAPID private key, the alerts chosen, its quiet range), sealed in this browser into one secret of
// the repository; on the device, its slot number, its choice and a mark of the subscription.
import { ds, rerender } from '../app';
import { alertHtml, switchField } from '../components';
import { IOS_GESTURE, isStandalone } from '../install';
import { term } from '../lexicon';
import { minuteField, minuteText } from '../offpeak';
import {
  ALERTES,
  type Alerte,
  type DevicePref,
  type DeviceStatus,
  type PushDeps,
  type PushRegistration,
  SLOTS,
  type Support,
  activate,
  deactivate,
  deviceStatus,
  parseDevicePref,
  quietTyped,
  settledWithin,
  slotSecret,
  support,
  usedSlots,
} from '../push';
import { track } from '../ready';
import { lsKey } from '../scope';
import { deletePushSecret, hasToken, listSecrets, putSecret, runPushTrial } from '../settings';
import { isIos } from '../storage';
import { html } from '../trusted';
import { esc } from '../ui';
import { scopeTag } from './settings';
import { tokenHint } from './household-secret';
import '../simulators.css';

const LS = lsKey('push');
const ALL: Alerte[] = ALERTES.map((a) => a.code);

let message: { ok: boolean; text: string } | null = null;
let busy = false;
/** The alerts ticked on screen, before they are saved (kept while the card redraws). */
let draft: Alerte[] | null = null;
/** #1199: the quiet range typed, before it is saved (minutes; NaN: empty field). */
let quietDraft: { from: number; to: number } | null = null;
/** Slots taken in the repository, read with the token (names of secrets only). */
let taken: number[] | null = null;

function readPref(): DevicePref | null {
  try {
    return parseDevicePref(JSON.parse(localStorage.getItem(LS) ?? 'null'));
  } catch {
    return null;
  }
}
function remember(pref: DevicePref | null) {
  try {
    if (pref) localStorage.setItem(LS, JSON.stringify(pref));
    else localStorage.removeItem(LS);
  } catch {
    /* private browsing: the state is read from the browser's subscription next time */
  }
}

function currentSupport(): Support {
  const notification = 'Notification' in window;
  return support({
    secure: window.isSecureContext,
    worker: 'serviceWorker' in navigator,
    push: 'PushManager' in window,
    notification,
    ios: isIos(navigator.userAgent, navigator.maxTouchPoints),
    standalone: isStandalone(),
    permission: notification ? Notification.permission : 'default',
  });
}

async function registration(): Promise<PushRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg && 'pushManager' in reg ? (reg as unknown as PushRegistration) : null;
}

const deps = (repo: string): PushDeps => ({
  permission: () => Notification.requestPermission(),
  registration,
  secretNames: () => listSecrets(repo),
  seal: (name, value) => putSecret(repo, name, value),
  remove: (name) => deletePushSecret(repo, name),
  remember,
});

/** The browser has this long to say which subscription it holds: some never answer (WebKit without
 * a push service, seen in the CI), and the page would wait for ever. */
const ANSWER_MS = 3000;
/** The address of the subscription this browser holds now (never shown, never kept). */
async function liveEndpoint(): Promise<string | null> {
  try {
    const asked = registration().then((reg) => reg?.pushManager.getSubscription() ?? null);
    const sub = await settledWithin(asked, ANSWER_MS);
    const json = sub?.toJSON() as { endpoint?: unknown } | undefined;
    return typeof json?.endpoint === 'string' ? json.endpoint : null;
  } catch {
    return null;
  }
}

const SUPPORT_TEXT: Record<Exclude<Support, 'ok'>, string> = {
  'ios-installer': `<strong>Sur iPhone et iPad, les notifications n'arrivent que dans l'appli installée sur l'écran d'accueil</strong> (iOS 16.4 ou plus récent). ${IOS_GESTURE} Ouvrez ensuite l'appli depuis son icône et revenez sur cet écran.`,
  'non-securise': "Cette page n'est pas ouverte en HTTPS : le navigateur n'y autorise pas les notifications.",
  absent: "Ce navigateur ne sait pas recevoir de notifications d'une application web (ou il est trop ancien : sur iPhone et iPad, iOS 16.4 au moins, depuis l'appli installée sur l'écran d'accueil).",
  refuse: "Les notifications sont refusées pour ce site. Autorisez-les dans les réglages du navigateur (ou de l'appli installée), puis rechargez la page.",
};

const STATUS_TEXT: Record<DeviceStatus, (slot: number) => string> = {
  inactive: () => '<span class="muted">Désactivées sur cet appareil.</span>',
  active: (slot) => `<span class="tag tag-good">actives</span> Appareil n°\u00a0${slot} sur ${SLOTS}.`,
  'a-refaire': (slot) =>
    `<span class="tag tag-warn">à réactiver</span> Appareil n°\u00a0${slot} : le navigateur n'a plus l'abonnement enregistré (après « Recharger l'application », un effacement des données du site, ou un renouvellement par le navigateur).`,
};

export function mountPush(card: HTMLElement | null, repo: () => string): Promise<void> | void {
  if (!card || !ds || !card.isConnected) return;
  return track(render(card, repo));
}

/** Counts the renders: one that waited for the browser never draws over a later one. */
let drawn = 0;

async function render(card: HTMLElement, repo: () => string, focus?: string): Promise<void> {
  const mine = ++drawn;
  const pref = readPref();
  const sup = currentSupport();
  const status = await deviceStatus(pref, pref && sup === 'ok' ? await liveEndpoint() : null);
  if (!card.isConnected || mine !== drawn) return;
  const demo = ds!.source === 'demo';
  const canWrite = !demo && hasToken();
  const usable = sup === 'ok' && canWrite && !busy;
  const chosen = draft ?? pref?.alertes ?? ALL;
  const quiet = quietDraft ?? pref?.calme ?? { from: NaN, to: NaN };
  const time = (m: number) => (m >= 0 ? minuteField(m) : '');
  const others = (taken ?? []).filter((n) => n !== pref?.slot);
  card.hidden = false;
  card.innerHTML = html`<div class="card-head"><h2>Notifications sur cet appareil</h2>${scopeTag('appareil')}</div>
    <p class="hint">Les alertes de la collecte de la nuit (un échec, un jeton à renouveler, une ${term('veille')} en hausse…) arrivent aussi ici, en notification, avec une pastille sur l'icône de l'appli. Le texte ne donne <strong>ni valeur ni nom</strong> : il mène à l'écran qui les montre. Les issues GitHub et leurs e-mails continuent.</p>
    ${sup === 'ok' ? '' : alertHtml(sup === 'ios-installer' ? 'info' : 'warn', SUPPORT_TEXT[sup])}
    <p class="hint" id="push-status">${STATUS_TEXT[status](pref?.slot ?? 0)}${status === 'active' && pref?.calme ? ` Sans son ni vibration de ${minuteText(pref.calme.from)} à ${minuteText(pref.calme.to)}.` : ''}</p>
    <fieldset class="sim-choices"><legend>Alertes reçues sur cet appareil</legend>
      ${ALERTES.map((a) => switchField(a.label, chosen.includes(a.code), { 'data-push-alert': a.code }, { sub: a.sub })).join('')}
    </fieldset>
    <div class="sim-form" role="group" aria-label="Plage calme" aria-describedby="push-quiet-hint">
      <label>Plage calme, début (facultatif)<input type="time" step="60" data-push-quiet="from" value="${time(quiet.from)}"></label>
      <label>Plage calme, fin<input type="time" step="60" data-push-quiet="to" value="${time(quiet.to)}"></label>
    </div>
    <p class="hint muted" id="push-quiet-hint">Pendant cette plage, à l'heure de cet appareil, une alerte s'affiche tout de suite mais sans son ni vibration ; elle peut passer minuit (22 h à 8 h). Les deux champs vides : aucune plage. Un navigateur ancien peut sonner quand même (Safari avant 16.6, Firefox avant 132).</p>
    <div class="controls">
      <button type="button" class="primary small" id="push-on" ${usable ? '' : 'disabled'}>${status === 'inactive' ? 'Activer les notifications' : status === 'active' ? 'Enregistrer ce choix' : 'Réactiver les notifications'}</button>
      <button type="button" class="btn secondary small" id="push-trial" ${usable && status === 'active' ? '' : 'disabled'}>Envoyer une notification d'essai</button>
      <button type="button" class="link" id="push-off" ${pref && !busy && !demo ? '' : 'disabled'}>Désactiver sur cet appareil</button>
    </div>
    <p class="hint muted">${
      demo
        ? "Mode démonstration : rien n'est enregistré."
        : canWrite
          ? "L'essai est envoyé par GitHub, par le même chemin que les alertes : il arrive en une à deux minutes, sans son pendant la plage calme."
          : `${tokenHint} Sur le téléphone d'un proche, le propriétaire saisit son jeton le temps de l'activation : il n'y est pas gardé.`
    }</p>
    ${
      canWrite && others.length
        ? `<h3 class="money-h">Autres appareils abonnés</h3><div id="push-others">${others
            .map((n) => `<p class="hint">Appareil n°\u00a0${n} · <button type="button" class="link" data-push-remove="${n}" ${busy ? 'disabled' : ''}>Retirer<span class="sr-only"> l'appareil n°\u00a0${n}</span></button></p>`)
            .join('')}</div><p class="hint muted">Un téléphone perdu ou remplacé se retire ici : il ne recevra plus rien.</p>`
        : ''
    }
    <details class="table-details"><summary>Ce qui est enregistré, et ce qui part chez des tiers</summary>
      <p class="hint muted">L'abonnement de cet appareil (son adresse chez le service de notification de son navigateur, ses clés, les alertes choisies, la plage calme) est scellé dans ce navigateur et rangé dans un secret du dépôt, <code>PUSH_SUBSCRIPTION_1</code> à <code>PUSH_SUBSCRIPTION_${SLOTS}</code> : personne ne peut le relire, pas même cette appli. Cet appareil ne garde que son numéro, les alertes choisies, la plage calme et une empreinte de l'abonnement.</p>
      <p class="hint muted">À chaque alerte, la collecte remet au service de notification du navigateur (Apple, Google, Mozilla ou Microsoft) un message chiffré pour cet appareil : ce service voit l'heure de l'envoi et une taille, toujours la même, jamais le texte. Comme les alertes, une notification peut arriver jusqu'à 24 h après les faits : ce n'est pas un dispositif de sécurité.</p>
    </details>
    ${message ? alertHtml(message.ok ? 'info' : 'bad', esc(message.text), { role: 'status', id: 'push-msg' }) : ''}`;
  if (focus) card.querySelector<HTMLElement>(focus)?.focus();

  /** The hours on screen, read now: clearing the last part of an hour, or typing half of one, sends no
   * `input` event. -1: a half-typed hour, that the redraw empties; it is kept as the empty field it becomes. */
  const keepQuiet = () => {
    const at = (end: string) => {
      const f = card.querySelector<HTMLInputElement>(`[data-push-quiet="${end}"]`)!;
      return f.validity.badInput ? -1 : f.valueAsNumber / 60_000;
    };
    const typed = { from: at('from'), to: at('to') };
    quietDraft = { from: typed.from < 0 ? NaN : typed.from, to: typed.to < 0 ? NaN : typed.to };
    return typed;
  };
  /** Before a redraw that is not a save: a half-typed hour it empties is told, never lost in silence. */
  const halfTyped = () => {
    const typed = keepQuiet();
    const why = typed.from < 0 || typed.to < 0 ? quietTyped(typed.from, typed.to) : null;
    return typeof why === 'string' ? { ok: false, text: why } : null;
  };
  const again = (from?: string) => (card.isConnected ? track(render(card, repo, from)) : (rerender(), Promise.resolve()));
  if (canWrite && taken === null) {
    taken = [];
    void track(
      listSecrets(repo())
        .then((names) => (taken = usedSlots(names)))
        .catch(() => (taken = [])) // the activation will name the missing permission
        .then(() => {
          if (card.querySelector('[data-push-quiet]')) message = halfTyped() ?? message;
          return again();
        }),
    );
  }
  for (const box of card.querySelectorAll<HTMLInputElement>('[data-push-alert]')) {
    box.addEventListener('change', () => {
      const code = box.dataset.pushAlert as Alerte;
      draft = ALL.filter((c) => (c === code ? box.checked : chosen.includes(c)));
      message = halfTyped();
      void again(`[data-push-alert="${code}"]`);
    });
  }
  // no redraw: the field being typed in keeps its focus
  for (const field of card.querySelectorAll('[data-push-quiet]')) field.addEventListener('input', keepQuiet);
  const run = (from: string, action: () => Promise<string>) => {
    busy = true;
    message = { ok: true, text: 'En cours…' };
    const done = action()
      .then((text) => (message = { ok: true, text }))
      .catch((err: Error) => (message = { ok: false, text: err.message }))
      .finally(() => {
        busy = false;
        taken = null; // read again: a slot was taken or freed
      })
      .then(() => again(from));
    void track(done);
    void again(from);
  };
  card.querySelector('#push-on')!.addEventListener('click', () => {
    // the permission is asked inside activate(), first, still within this click
    const wanted = chosen;
    const typed = keepQuiet();
    const calme = quietTyped(typed.from, typed.to);
    if (typeof calme === 'string') {
      message = { ok: false, text: calme };
      void again('[data-push-quiet="from"]');
      return;
    }
    run('#push-on', async () => {
      const done = await activate(deps(repo()), wanted, pref, calme);
      if (!done.ok) throw new Error(done.why);
      draft = null;
      quietDraft = null;
      return `Notifications activées sur cet appareil (n°\u00a0${done.slot}), scellées en secret : elles partiront à la prochaine alerte de la collecte. « Envoyer une notification d'essai » le vérifie tout de suite.`;
    });
  });
  card.querySelector('#push-trial')!.addEventListener('click', () => {
    if (pref) run('#push-trial', () => runPushTrial(repo(), pref.slot).then(() => "Essai demandé à GitHub : la notification arrive sur cet appareil en une à deux minutes. Rien au bout de cinq minutes ? Le journal du workflow « Notification d'essai » (onglet Actions du dépôt) dit pourquoi."));
  });
  card.querySelector('#push-off')!.addEventListener('click', () => {
    if (!pref) return;
    run('#push-on', async () => {
      const freed = await deactivate(deps(repo()), pref, canWrite);
      draft = null;
      quietDraft = null;
      return freed
        ? 'Notifications désactivées sur cet appareil ; son abonnement est retiré du dépôt.'
        : `Notifications désactivées sur cet appareil. Son emplacement n°\u00a0${pref.slot} reste dans le dépôt : le propriétaire peut le retirer depuis cet écran (${slotSecret(pref.slot)}).`;
    });
  });
  for (const b of card.querySelectorAll<HTMLButtonElement>('[data-push-remove]')) {
    b.addEventListener('click', () => {
      const n = Number(b.dataset.pushRemove);
      run('#push-on', () => deletePushSecret(repo(), slotSecret(n)).then(() => `Appareil n°\u00a0${n} retiré : il ne recevra plus de notification.`));
    });
  }
}
