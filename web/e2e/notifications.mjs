// #800: ⚙ Objectifs et alertes → « Notifications sur cet appareil », and the push received by the
// service worker. GitHub's API is answered by the test (no network), for a fictitious repository.
// - real data (the demo's files, passphrase « demo »): nothing asked of GitHub before the token;
//   « Activer » asks the permission, subscribes with a key pair made in the page, and seals the
//   subscription, its VAPID private key and the alerts chosen into the first free slot (the sealed
//   box is opened here: the private key is the one of the public key given to the browser, and
//   the collector reads the same JSON); the device keeps its slot and its choice, never the
//   address; « Envoyer une notification d'essai » launches the workflow for that slot; another
//   device is removed; « Désactiver » ends the subscription and frees the slot; every call goes to
//   api.github.com for this repository only; axe; 200 % at 360 px;
//   #1199: a quiet range is typed, sealed with the subscription, then emptied;
// - the demo: the card is shown, nothing can be written, GitHub is never called;
// - an iPhone outside its installed app: the card says to install it first, and how;
// - the built service worker (dist/sw.js and sw-push.js) receives a push: the notification is
//   shown with its title, its sentence and its page (silent within the quiet range of the device); a touched notification opens that page.
//
// Chromium only, and what is simulated, with the reason measured (27/12/2026, Playwright 1.63):
// - `pushManager.subscribe()` is replaced by a fake in every browser: in Playwright's Chromium it
//   rejects (« AbortError: Registration failed - permission denied », no push service behind an
//   automated browser), so no real subscription can be made in a test;
// - Playwright's WebKit cannot run this script: `Notification.permission` stays « default » after
//   `grantPermissions(['notifications'])`, `pushManager.subscribe()` rejects any key
//   (« InvalidAccessError: applicationServerKey must contain a valid P-256 public key », for a key
//   exported by its own WebCrypto), and it has no `ServiceWorker.deliverPushMessage` to hand a push
//   to the worker. Safari on a real iPhone is the owner's check (PR of #800);
// - the push is delivered to the worker by the DevTools protocol, which needs Chromium's new
//   headless mode (`channel: 'chromium'`): the old headless shell answers « denied » to
//   notifications whatever is granted.
// Run after `npm run build`: node e2e/notifications.mjs (port: E2E_PORT). Python and the collector
// are needed (as for the fixtures): the collector reads what the app sealed.
import { execFileSync } from 'node:child_process';
import { createECDH } from 'node:crypto';
import sodium from 'libsodium-wrappers';
import { chromium } from 'playwright';
import { frames, goto, openData, openDemo, ready, seriousAxe, startPreview } from './lib.mjs';
import { capturesOut } from './captures.mjs';
import { relay, unservedRequests } from './relais.mjs';

const OUT = capturesOut(); // #583: e2e/screenshots/ only in the CI's font
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4211));
const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const browser = await chromium.launch({ channel: 'chromium' });
const TOKEN = 'github_pat_FICTIF_pour_le_test';
const REPO = 'proprietaire-fictif/depot-fictif';
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abonnement-fictif-du-test';
// the device keys of RFC 8291, appendix A: public, hence fictitious
const UA_KEYS = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
await sodium.ready;
const BOX = sodium.crypto_box_keypair(); // the repository's key pair: the test opens what the app seals
const card = (page) => page.locator('#push-card');
const statusText = (page) => page.locator('#push-status').innerText();
/** Wait for the card's message once the action in progress is over. */
const settled = async (page) => {
  await page.waitForFunction(() => !!document.getElementById('push-msg') && !/En cours/.test(document.getElementById('push-msg').textContent ?? ''), null, { timeout: 15000 });
  await ready(page);
  return page.locator('#push-msg').innerText();
};

/** A fictitious repository as GitHub would answer about it. */
function fakeGitHub(secrets) {
  const gh = { secrets: new Set(secrets), calls: [], puts: [], deleted: [], dispatched: [] };
  gh.handle = async (r) => {
    const req = r.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    gh.calls.push({ method, url: req.url(), auth: req.headers().authorization ?? '' });
    const json = (body, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const repo = `/repos/${REPO}`;
    if (!path.startsWith(`${repo}/`)) return r.fulfill({ status: 404, body: '' });
    const rest = path.slice(repo.length);
    if (rest === '/actions/secrets' && method === 'GET') return json({ total_count: gh.secrets.size, secrets: [...gh.secrets].map((name) => ({ name })) });
    if (rest === '/actions/secrets/public-key') return json({ key: sodium.to_base64(BOX.publicKey, sodium.base64_variants.ORIGINAL), key_id: 'cle-fictive' });
    const secret = /^\/actions\/secrets\/([A-Z0-9_]+)$/.exec(rest);
    if (secret && method === 'PUT') {
      gh.puts.push({ name: secret[1], body: req.postData() ?? '' });
      gh.secrets.add(secret[1]);
      return r.fulfill({ status: 201, body: '' });
    }
    if (secret && method === 'DELETE') {
      gh.deleted.push(secret[1]);
      return r.fulfill({ status: gh.secrets.delete(secret[1]) ? 204 : 404, body: '' });
    }
    const run = /^\/actions\/workflows\/([\w.-]+)\/dispatches$/.exec(rest);
    if (run && method === 'POST') {
      gh.dispatched.push({ workflow: run[1], body: JSON.parse(req.postData() ?? 'null') });
      return r.fulfill({ status: 204, body: '' });
    }
    return r.fulfill({ status: 404, body: '' });
  };
  return gh;
}

/** What the app sealed into a secret, opened with the repository's private key. */
const opened = (put) => sodium.to_string(sodium.crypto_box_seal_open(sodium.from_base64(JSON.parse(put.body).encrypted_value, sodium.base64_variants.ORIGINAL), BOX.publicKey, BOX.privateKey));

const used = (ctx) =>
  ctx.addInitScript(() => {
    try {
      if (!localStorage.getItem('intuis-history:state')) localStorage.setItem('intuis-history:state', '{}'); // a device already used: no first launch
    } catch {}
  });

/** The app's worker registration replaced by a fake push manager (see the header): `__push` records. */
const fakePushManager = (ctx) =>
  ctx.addInitScript(
    ({ endpoint, keys }) => {
      const state = { calls: [], key: null, live: null };
      window.__push = state;
      const make = () => ({
        endpoint,
        toJSON: () => ({ endpoint, expirationTime: null, keys }),
        unsubscribe: async () => {
          state.calls.push('unsubscribe');
          state.live = null;
          return true;
        },
      });
      const registration = {
        pushManager: {
          getSubscription: async () => state.live,
          subscribe: async (options) => {
            state.calls.push(`subscribe userVisibleOnly=${options.userVisibleOnly}`);
            state.key = Array.from(new Uint8Array(options.applicationServerKey.buffer ?? options.applicationServerKey));
            state.live = make();
            return state.live;
          },
        },
      };
      navigator.serviceWorker.getRegistration = async () => registration;
    },
    { endpoint: ENDPOINT, keys: UA_KEYS },
  );

const dataAsDemo = (ctx) =>
  ctx.route(
    (url) => url.pathname.startsWith('/data/'),
    async (r) => relay(r, `${base}demo/${new URL(r.request().url()).pathname.slice('/data/'.length)}`),
  );

/** Nothing wider than the screen with the text at 200 %. */
async function fitsAt200(page, what) {
  const wide = await page.evaluate(async () => {
    const s = document.createElement('style');
    s.textContent = 'html { font-size: 200% !important; }';
    document.head.append(s);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const cardEl = document.getElementById('push-card');
    const out = [...cardEl.querySelectorAll('*')].filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > window.innerWidth + 1).map((el) => `${el.tagName.toLowerCase()}#${el.id}.${el.className}`);
    const page = document.documentElement.scrollWidth > window.innerWidth + 1;
    s.remove();
    return { out: out.slice(0, 3), page };
  });
  check(!wide.page && wide.out.length === 0, `${what} : à 200 %, la carte dépasse l'écran (${wide.out.join(', ') || 'page plus large que l’écran'})`);
}

try {
  // ---------------------------------------------------------------- real data: the whole path
  {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    await ctx.grantPermissions(['notifications'], { origin: new URL(base).origin });
    await dataAsDemo(ctx);
    await used(ctx);
    await fakePushManager(ctx);
    const gh = fakeGitHub(['INTUIS_USERNAME', 'PUSH_SUBSCRIPTION_1', 'PUSH_SUBSCRIPTION_4']);
    await ctx.route('https://api.github.com/**', gh.handle);
    const outside = [];
    const chunks = [];
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`erreur JS ${e.message}`));
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (url.origin !== new URL(base).origin && url.hostname !== 'api.github.com') outside.push(r.url());
      if (/\/assets\/push-[^/]*\.js$/.test(url.pathname)) chunks.push(url.pathname);
    });
    await openData(page, base, 'demo', 'accueil');
    check(chunks.length === 0, 'le code des notifications est chargé dès l’Accueil (il doit l’être à la demande)');
    await goto(page, 'parametres-objectifs');
    await card(page).locator('h2').waitFor({ timeout: 15000 });
    check(chunks.length === 1, `module des notifications chargé ${chunks.length} fois`);
    check(/Désactivées/.test(await statusText(page)), `sans abonnement, l’état n’est pas « Désactivées » : ${await statusText(page)}`);
    check(await page.locator('#push-on').isDisabled(), 'sans jeton, « Activer » est utilisable');
    check(/jeton GitHub/.test(await card(page).innerText()), 'sans jeton, la carte ne dit pas de connecter un jeton');
    check(gh.calls.length === 0, 'GitHub appelé avant la saisie du jeton');
    check((await card(page).locator('[data-push-alert]').count()) === 7, 'la carte ne propose pas les sept alertes');

    // the token is typed in ⚙ Sources de données, then kept for the visit
    await goto(page, 'parametres-sources');
    await page.locator('#gh-login input[name="repo"]').fill(REPO);
    await page.locator('#gh-login input[name="token"]').fill(TOKEN);
    await page.locator('#gh-login-btn').click();
    await page.locator('#gh-logout').waitFor({ timeout: 10000 });
    await goto(page, 'parametres-objectifs');
    await page.locator('#push-on:not([disabled])').waitFor({ timeout: 15000 });
    await page.locator('#push-others').waitFor({ timeout: 10000 });
    check(/n°\s1/.test(await page.locator('#push-others').innerText()) && /n°\s4/.test(await page.locator('#push-others').innerText()), 'les autres appareils abonnés (n° 1 et n° 4) ne sont pas listés');

    // two alerts switched off, then « Activer »
    await card(page).locator('[data-push-alert="ia"]').uncheck();
    await card(page).locator('[data-push-alert="veille"]').uncheck();
    check((await page.evaluate(() => document.activeElement?.getAttribute('data-push-alert'))) === 'veille', 'après un choix, le focus quitte l’interrupteur touché');
    // #1199: a quiet range with one hour only is told and writes nothing; then 22 h → 8 h
    const quiet = (end) => card(page).locator(`[data-push-quiet="${end}"]`);
    check((await quiet('from').inputValue()) === '' && (await quiet('to').inputValue()) === '', 'une plage calme est proposée par défaut');
    await quiet('from').fill('22:00');
    await page.locator('#push-on').click();
    check(/Plage calme/.test(await settled(page)) && gh.puts.length === 0, 'une plage calme sans heure de fin est acceptée');
    // an hour typed without its minutes sends no `input` event: told, never saved as « no range »
    const HALF = /Plage calme\s: donnez/;
    await quiet('from').fill('');
    await quiet('from').focus();
    await page.keyboard.type('10');
    await page.locator('#push-on').click();
    check(HALF.test(await settled(page)) && gh.puts.length === 0, 'une heure à demi tapée est perdue sans rien dire à l’enregistrement');
    await quiet('from').focus();
    await page.keyboard.type('10');
    await card(page).locator('[data-push-alert="jour"]').uncheck();
    await card(page).locator('#push-msg').waitFor({ timeout: 5000 }).catch(() => errors.push('une heure à demi tapée est effacée sans rien dire par un interrupteur'));
    await card(page).locator('[data-push-alert="jour"]').check();
    await page.locator('#push-msg').waitFor({ state: 'detached', timeout: 5000 }).catch(() => errors.push('le message de la plage calme reste après un autre choix'));
    await quiet('from').fill('22:00');
    await quiet('to').fill('08:00');
    await card(page).locator('[data-push-alert="jour"]').uncheck();
    await card(page).locator('[data-push-alert="jour"]').check();
    check((await quiet('from').inputValue()) === '22:00' && (await quiet('to').inputValue()) === '08:00', 'un interrupteur touché efface la plage calme saisie');
    await page.locator('#push-on').click();
    const done = await settled(page);
    check(/activées sur cet appareil \(n°\s2\)/.test(done), `message après l’activation : « ${done} »`);
    check(/actives/.test(await statusText(page)) && /n°\s2 sur 6/.test(await statusText(page)), `état après l’activation : « ${await statusText(page)} »`);
    const push = await page.evaluate(() => window.__push);
    check(push.calls.join() === 'subscribe userVisibleOnly=true', `appels au navigateur : ${push.calls.join()}`);
    check(gh.puts.length === 1 && gh.puts[0].name === 'PUSH_SUBSCRIPTION_2', `secret écrit : ${gh.puts.map((p) => p.name).join()} (attendu : le premier emplacement libre, n° 2)`);
    const put = gh.puts[0];
    for (const clear of ['abonnement-fictif', UA_KEYS.auth, UA_KEYS.p256dh]) check(!put?.body.includes(clear), `l’abonnement part en clair (« ${clear} »)`);
    const sealed = put ? JSON.parse(opened(put)) : {};
    check(sealed.endpoint === ENDPOINT && sealed.keys?.p256dh === UA_KEYS.p256dh && sealed.keys?.auth === UA_KEYS.auth, 'le secret scellé ne contient pas l’abonnement du navigateur');
    check(JSON.stringify(sealed.alertes) === JSON.stringify(['collecte', 'jeton', 'froid', 'jour', 'appareil']), `alertes scellées : ${JSON.stringify(sealed.alertes)}`);
    check(JSON.stringify(sealed.calme) === '{"from":1320,"to":480}', `plage calme scellée : ${JSON.stringify(sealed.calme)}`);
    check(/Sans son ni vibration de 22\sh à 8\sh/.test(await statusText(page)), `plage calme non dite : « ${await statusText(page)} »`);
    // the private key sealed is the one of the public key handed to the browser's push service
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(Buffer.from(String(sealed.vapid), 'base64url'));
    const given = Buffer.from(push.key ?? []).toString('base64url');
    check(given.length === 87 && ecdh.getPublicKey().toString('base64url') === given, 'la clé VAPID scellée n’est pas celle de la clé publique donnée au navigateur');
    // the collector reads that very secret, and signs with that key
    const collector = execFileSync('python3', ['-c', 'import sys; from collector import push; s = push.parse_subscription(sys.stdin.read()); print(push.public_key(s.vapid), ",".join(s.alertes), s.quiet)'], {
      cwd: new URL('../../', import.meta.url),
      input: put ? opened(put) : '',
      encoding: 'utf8',
    }).trim();
    check(collector === `${given} collecte,jeton,froid,jour,appareil (1320, 480)`, `le collecteur ne lit pas ce que l’appli a scellé : « ${collector} »`);
    // the device: its slot, its choice and a mark, never the address nor a key
    const stored = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.endsWith(':push')));
    check(/ne garde que [^.]*plage calme/.test(await card(page).locator('.table-details').textContent()), 'la plage calme gardée sur l’appareil n’est pas dite');
    check(stored.length === 1 && JSON.parse(stored[0][1]).slot === 2, `préférence gardée sur l’appareil : ${JSON.stringify(stored)}`);
    const everything = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
    for (const secret of ['abonnement-fictif', 'fcm.googleapis', UA_KEYS.auth, String(sealed.vapid), TOKEN]) check(!everything.includes(secret), `l’appareil garde « ${secret} » dans son stockage`);
    for (const v of await seriousAxe(page)) errors.push(`notifications actives : axe « ${v.id} » → ${v.targets.join(' | ')}`);
    await fitsAt200(page, 'notifications actives');
    await card(page).screenshot({ path: `${OUT}/notifications-actives.png` });

    // the trial: asked of GitHub, for this device's slot
    await page.locator('#push-trial').click();
    const trial = await settled(page);
    check(/Essai demandé/.test(trial), `message après l’essai : « ${trial} »`);
    check(gh.dispatched.length === 1 && gh.dispatched[0].workflow === 'notification-essai.yml' && gh.dispatched[0].body?.inputs?.emplacement === '2' && gh.dispatched[0].body?.ref === 'main', `workflow lancé : ${JSON.stringify(gh.dispatched)}`);

    // another device (a lost phone) is removed by the owner
    await page.locator('[data-push-remove="4"]').click();
    const removed = await settled(page);
    check(/n°\s4 retiré/.test(removed) && gh.deleted.join() === 'PUSH_SUBSCRIPTION_4', `retrait d’un autre appareil : « ${removed} », supprimé : ${gh.deleted.join()}`);
    await page.waitForFunction(() => !document.querySelector('[data-push-remove="4"]'), null, { timeout: 10000 });

    // the choice is changed: a new subscription and a new key in the same slot
    await card(page).locator('[data-push-alert="jour"]').uncheck();
    // #1199: emptied with the keyboard, part by part (the end of it sends no `input` event); a click in
    // the middle is refused, and the empty fields it leaves are then saved as no range
    await quiet('from').focus();
    await page.keyboard.press('Backspace');
    await page.locator('#push-on').click();
    check(HALF.test(await settled(page)) && gh.puts.length === 1, 'une heure à demi effacée est enregistrée');
    check((await quiet('from').inputValue()) === '' && (await quiet('to').inputValue()) === '08:00', 'après le refus, les champs ne disent pas ce qui sera enregistré');
    await quiet('to').focus();
    for (let i = 0; i < 3; i++) { // hour, minutes, and AM/PM in an English browser
      await page.keyboard.press('Backspace');
      await page.keyboard.press('ArrowRight');
    }
    await page.locator('#push-on').click();
    check(/activées/.test(await settled(page)), 'plage calme vidée au clavier : l’enregistrement est refusé');
    const again = gh.puts.length === 2 ? JSON.parse(opened(gh.puts[1])) : {};
    check(gh.puts[1]?.name === 'PUSH_SUBSCRIPTION_2' && JSON.stringify(again.alertes) === JSON.stringify(['collecte', 'jeton', 'froid', 'appareil']), `choix changé : ${gh.puts[1]?.name}, ${JSON.stringify(again.alertes)}`);
    check(!('calme' in again) && !/Sans son/.test(await statusText(page)), `plage calme effacée, encore scellée : ${JSON.stringify(again.calme)}`);
    check(again.vapid !== sealed.vapid, 'choix changé : la même clé VAPID est scellée une seconde fois');

    // « Désactiver »: the subscription is ended, the slot freed, nothing left on the device
    await page.locator('#push-off').click();
    const off = await settled(page);
    check(/désactivées/.test(off) && /retiré du dépôt/.test(off), `message après la désactivation : « ${off} »`);
    check(gh.deleted.join() === 'PUSH_SUBSCRIPTION_4,PUSH_SUBSCRIPTION_2', `secrets supprimés : ${gh.deleted.join()}`);
    check((await page.evaluate(() => window.__push.calls.at(-1))) === 'unsubscribe', 'l’abonnement du navigateur n’est pas résilié');
    check((await page.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith(':push')).length)) === 0, 'la préférence de l’appareil reste après la désactivation');
    check(/Désactivées/.test(await statusText(page)), `état après la désactivation : « ${await statusText(page)} »`);

    // every call: api.github.com, this repository, the token in the header only; nothing else leaves
    for (const c of gh.calls) {
      check(c.url.startsWith(`https://api.github.com/repos/${REPO}/`), `appel hors du dépôt : ${c.method} ${c.url}`);
      check(c.auth === `Bearer ${TOKEN}` && !c.url.includes(TOKEN), `jeton mal transmis : ${c.method} ${c.url}`);
    }
    check(outside.length === 0, `requêtes vers un tiers : ${outside.join(', ')}`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- a refused permission, a subscription lost
  {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    await ctx.grantPermissions(['notifications'], { origin: new URL(base).origin });
    await dataAsDemo(ctx);
    await used(ctx);
    await fakePushManager(ctx);
    const gh = fakeGitHub(['INTUIS_USERNAME']);
    await ctx.route('https://api.github.com/**', gh.handle);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`erreur JS ${e.message}`));
    await openData(page, base, 'demo', 'parametres-sources');
    await page.locator('#gh-login input[name="repo"]').fill(REPO);
    await page.locator('#gh-login input[name="token"]').fill(TOKEN);
    await page.locator('#gh-login-btn').click();
    await page.locator('#gh-logout').waitFor({ timeout: 10000 });
    await goto(page, 'parametres-objectifs');
    await page.locator('#push-on:not([disabled])').waitFor({ timeout: 15000 });
    // the reader answers « not now » to the browser: nothing is subscribed, nothing is written
    await page.evaluate(() => (Notification.requestPermission = async () => 'default'));
    await page.locator('#push-on').click();
    const refused = await settled(page);
    check(/rien n’est activé/.test(refused), `permission non donnée : « ${refused} »`);
    check(gh.puts.length === 0 && (await page.evaluate(() => window.__push.calls.length)) === 0, 'permission non donnée : un abonnement ou un secret a été écrit');
    await page.evaluate(() => (Notification.requestPermission = async () => 'granted'));
    await page.locator('#push-on').click();
    await settled(page);
    check(/actives/.test(await statusText(page)), `activation : « ${await statusText(page)} »`);
    // the browser lost the subscription (« Recharger l'application », site data cleared): the card says so
    await page.evaluate(() => (window.__push.live = null));
    await goto(page, 'parametres-sources');
    await goto(page, 'parametres-objectifs');
    await page.locator('#push-status').waitFor({ timeout: 15000 });
    check(/à réactiver/.test(await statusText(page)), `abonnement perdu par le navigateur : « ${await statusText(page)} »`);
    check(/Réactiver/.test(await page.locator('#push-on').innerText()), 'abonnement perdu : le bouton ne propose pas de réactiver');
    for (const v of await seriousAxe(page)) errors.push(`notifications à réactiver : axe « ${v.id} » → ${v.targets.join(' | ')}`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- the demo: nothing is written
  {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    const calls = [];
    await ctx.route('https://api.github.com/**', (r) => {
      calls.push(r.request().url());
      return r.fulfill({ status: 404, body: '' });
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`démo : erreur JS ${e.message}`));
    await openDemo(page, base, null, 'parametres-objectifs');
    await card(page).locator('h2').waitFor({ timeout: 15000 });
    check(/Mode démonstration/.test(await card(page).innerText()), 'démo : la carte ne dit pas que rien n’est enregistré');
    for (const id of ['#push-on', '#push-trial', '#push-off']) check(await page.locator(id).isDisabled(), `démo : ${id} est utilisable`);
    check(calls.length === 0, `démo : GitHub appelé (${calls.join(', ')})`);
    for (const v of await seriousAxe(page)) errors.push(`démo, notifications : axe « ${v.id} » → ${v.targets.join(' | ')}`);
    await fitsAt200(page, 'démo');
    await ctx.close();
  }

  // ---------------------------------------------------------------- an iPhone outside its installed app
  {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      serviceWorkers: 'block',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`iPhone : erreur JS ${e.message}`));
    await openDemo(page, base, null, 'parametres-objectifs');
    await card(page).locator('h2').waitFor({ timeout: 15000 });
    const text = await card(page).innerText();
    check(/installée sur l'écran d'accueil/.test(text) && /iOS 16\.4/.test(text) && /Partager/.test(text), 'iPhone hors de l’appli installée : la carte ne dit pas de l’installer d’abord, ni comment');
    check(await page.locator('#push-on').isDisabled(), 'iPhone hors de l’appli installée : « Activer » est utilisable');
    await card(page).screenshot({ path: `${OUT}/notifications-iphone.png` });
    await ctx.close();
  }

  // ---------------------------------------------------------------- the built worker receives a push
  {
    const origin = new URL(base).origin;
    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
    await ctx.grantPermissions(['notifications'], { origin });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`worker : erreur JS ${e.message}`));
    await openDemo(page, base);
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    const cdp = await ctx.newCDPSession(page);
    const registrations = new Map();
    cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => e.registrations.forEach((r) => registrations.set(r.scopeURL, r.registrationId)));
    await cdp.send('ServiceWorker.enable');
    await page.waitForFunction(() => true); // one round trip: the registrations known at « enable » have arrived
    for (let i = 0; i < 50 && !registrations.has(scope); i++) await frames(page);
    check(registrations.has(scope), `le service worker de l’appli n’est pas enregistré (${scope})`);
    const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, body: n.body, tag: n.tag, hash: n.data?.hash, silent: n.silent })));
    // Chromium's own record of what it displayed. Not a poll of getNotifications(): that call drops from
    // the list a notification still being displayed, so asking at every frame lost one now and then on a
    // busy machine, although the worker had shown it.
    const displayed = [];
    cdp.on('BackgroundService.backgroundServiceEventReceived', ({ backgroundServiceEvent: e }) => displayed.push(e.eventName));
    await cdp.send('BackgroundService.startObserving', { service: 'notifications' });
    await cdp.send('BackgroundService.setRecording', { shouldRecord: true, service: 'notifications' });
    const deliver = async (data, count) => {
      await cdp.send('ServiceWorker.deliverPushMessage', { origin, registrationId: registrations.get(scope), data });
      const until = Date.now() + 15000;
      while (displayed.length < count && Date.now() < until) await frames(page);
      if (displayed.length < count) errors.push(`push remis au worker : pas de notification n° ${count} affichée`);
    };
    await deliver(JSON.stringify({ title: 'Veille en hausse', body: 'La consommation de veille du logement monte depuis plusieurs nuits.', url: '#usages-veille', tag: 'veille' }), 1);
    const first = (await shown())[0];
    check(first?.title === 'Veille en hausse' && /veille du logement/.test(first?.body ?? '') && first?.tag === 'veille' && first?.hash === '#usages-veille' && first?.silent !== true, `notification affichée : ${JSON.stringify(first)}`);
    // a message that is not one is still shown (a silent push costs the permission), without any address
    await deliver('pas du JSON', 2);
    const fallback = (await shown()).find((n) => n.tag === 'alerte');
    check(fallback?.title === 'Historique énergie' && fallback?.hash === '', `message illisible : ${JSON.stringify(fallback)}`);
    // #1199: within the quiet range (an hour on each side of the device's clock), shown and silent
    const minute = await page.evaluate(() => new Date().getHours() * 60 + new Date().getMinutes());
    await deliver(JSON.stringify({ title: 'Jour inhabituel', body: 'Hier…', url: '#etat', tag: 'jour', calme: { from: (minute + 1380) % 1440, to: (minute + 60) % 1440 } }), 3);
    const calm = (await shown()).find((n) => n.tag === 'jour');
    check(calm?.title === 'Jour inhabituel' && calm?.silent === true, `notification dans la plage calme : ${JSON.stringify(calm)}`);
    // a touched notification: the worker tells the open page, which goes to the screen
    await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'OPEN_PAGE', hash: '#usages-veille' } })));
    await page.waitForFunction(() => location.hash === '#usages-veille', null, { timeout: 10000 }).catch(() => errors.push('notification touchée : la page ouverte ne va pas à l’écran nommé'));
    await ready(page);
    check(/Veille/.test(await page.locator('main h1, main h2').first().innerText()), 'notification touchée : l’écran Veille n’est pas affiché');
    await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'OPEN_PAGE', hash: 'https://exemple.org/' } })));
    await frames(page);
    check((await page.evaluate(() => location.hash)) === '#usages-veille', 'un message forgé déplace la page');
    await ctx.close();
  }
} finally {
  await browser.close();
  await stop();
}

errors.push(...unservedRequests());
if (errors.length) {
  console.error(`notifications (#800) : ${errors.length} échec(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('notifications (#800) : activation scellée, essai, retrait, désactivation, démo, iPhone, push reçu par le service worker : OK');
