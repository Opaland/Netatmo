import sodium from 'libsodium-wrappers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APP_SECRETS,
  GROUPS,
  deletePushSecret,
  runPushTrial,
  HOUSEHOLD_SECRETS,
  expiryInfo,
  listSecrets,
  migratePlainVariable,
  noSaveAttrs,
  plainVariable,
  putSecret,
  repoFromLocation,
  runCollect,
  saveHouseholdSecret,
  setToken,
  validate,
  invalidFields,
  isOwnSite,
} from './settings';

afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('settings', () => {
  it('derives owner/repo from the GitHub Pages address only', () => {
    expect(repoFromLocation({ hostname: 'opaland.github.io', pathname: '/Netatmo/' } as Location)).toBe('opaland/Netatmo');
    expect(repoFromLocation({ hostname: 'localhost', pathname: '/' } as Location)).toBeNull();
  });

  it('#533 : le site du dépôt se reconnaît sans tenir compte de la casse (l’hôte est en minuscules)', () => {
    const site = { hostname: 'opaland.github.io', pathname: '/Netatmo/' } as Location;
    expect(isOwnSite('Opaland/Netatmo', site)).toBe(true);
    expect(isOwnSite('opaland/netatmo', site)).toBe(true);
    expect(isOwnSite('Opaland/Autre', site)).toBe(false);
    expect(isOwnSite('Opaland/Netatmo', { hostname: 'localhost', pathname: '/Netatmo/' } as Location)).toBe(false);
  });

  it('#233 : jeton et secrets marqués pour ne pas être proposés à l’enregistrement', () => {
    const secret = noSaveAttrs(true);
    expect(secret).toContain('type="password"');
    expect(secret).toContain('autocomplete="one-time-code"');
    expect(secret).not.toContain('autocomplete="off"');
    for (const a of ['data-1p-ignore', 'data-lpignore="true"', 'data-bwignore']) expect(secret).toContain(a);
    expect(noSaveAttrs(false)).toContain('type="text"');
    expect(noSaveAttrs(false)).toContain('data-lpignore="true"');
  });

  it('catches obvious typos before sending', () => {
    expect(validate('ENEDIS_PRM', '123')).toMatch(/14 chiffres/);
    expect(validate('ENEDIS_PRM', '01234567890123')).toBeNull();
    expect(validate('ANTHROPIC_API_KEY', 'abc')).toMatch(/sk-ant-/);
  });

  it('only accepts a Shelly Cloud server, like the collector (S-1.17)', () => {
    expect(validate('SHELLY_SERVER', 'shelly-103-eu.shelly.cloud')).toBeNull();
    expect(validate('SHELLY_SERVER', 'https://shelly-103-eu.shelly.cloud/')).toBeNull();
    expect(validate('SHELLY_SERVER', 'evil.example.com')).toMatch(/shelly\.cloud/);
    expect(validate('SHELLY_SERVER', 'x.shelly.cloud.evil.com')).toMatch(/shelly\.cloud/);
    expect(validate('SHELLY_AUTH_KEY', 'court')).toMatch(/incomplète/);
  });

  it('#752 : le compte Meross a son groupe, traité comme les autres (secret masqué, e-mail vérifié, jamais la phrase de passe)', async () => {
    const meross = GROUPS.find((g) => g.id === 'meross')!;
    expect(meross.fields.map((f) => [f.name, f.secret])).toEqual([
      ['MEROSS_EMAIL', false],
      ['MEROSS_PASSWORD', true],
    ]);
    expect(meross.help).toMatch(/sans double authentification/);
    expect(meross.help).toContain('D106');
    expect(validate('MEROSS_EMAIL', 'pas-une-adresse')).toMatch(/e-mail/);
    expect(validate('MEROSS_EMAIL', 'vous@exemple.fr')).toBeNull();
    expect(validate('MEROSS_PASSWORD', 'un mot de passe')).toBeNull();
    expect(invalidFields([['MEROSS_EMAIL', 'x'], ['MEROSS_PASSWORD', 'y']])).toEqual([{ name: 'MEROSS_EMAIL', label: 'E-mail du compte Meross', error: 'Adresse e-mail attendue.' }]);
    // no group ever offers the data passphrase, and writing it stays refused
    expect(GROUPS.flatMap((g) => g.fields.map((f) => f.name))).not.toContain('DATA_PASSPHRASE');
    const sent: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') sent.push(url);
      if (url.endsWith('/public-key')) {
        await sodium.ready;
        return new Response(JSON.stringify({ key: sodium.to_base64(sodium.crypto_box_keypair().publicKey, sodium.base64_variants.ORIGINAL), key_id: 'k1' }));
      }
      return new Response(null, { status: 204 });
    });
    setToken('t');
    await putSecret('o/r', 'MEROSS_PASSWORD', 'secret-fictif');
    await expect(putSecret('o/r', 'DATA_PASSPHRASE', 'x')).rejects.toThrow(/ne peut pas/);
    expect(sent).toEqual(['https://api.github.com/repos/o/r/actions/secrets/MEROSS_PASSWORD']);
  });

  it('seals each value with the repository public key; only the private key opens it', async () => {
    await sodium.ready;
    const pair = sodium.crypto_box_keypair();
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith('/public-key')) {
        return new Response(JSON.stringify({ key: sodium.to_base64(pair.publicKey, sodium.base64_variants.ORIGINAL), key_id: 'k1' }));
      }
      if (url.includes('/actions/secrets?')) return new Response(JSON.stringify({ secrets: [{ name: 'INTUIS_PASSWORD' }] }));
      return new Response(null, { status: 204 });
    });
    setToken('github_pat_test');
    expect([...(await listSecrets('o/r'))]).toEqual(['INTUIS_PASSWORD']);
    await putSecret('o/r', 'ENEDIS_TOKEN', 'mon-jeton');
    const put = calls.find((c) => c.init?.method === 'PUT')!;
    expect(put.url).toBe('https://api.github.com/repos/o/r/actions/secrets/ENEDIS_TOKEN');
    expect((put.init!.headers as Record<string, string>).Authorization).toBe('Bearer github_pat_test');
    const body = JSON.parse(String(put.init!.body));
    expect(body.key_id).toBe('k1');
    expect(String(put.init!.body)).not.toContain('mon-jeton'); // never in clear
    const opened = sodium.crypto_box_seal_open(
      sodium.from_base64(body.encrypted_value, sodium.base64_variants.ORIGINAL),
      pair.publicKey,
      pair.privateKey,
    );
    expect(sodium.to_string(opened)).toBe('mon-jeton');
  });

  it('refuses to overwrite the data passphrase (it would make the archive unreadable)', async () => {
    setToken('t');
    await expect(putSecret('o/r', 'DATA_PASSPHRASE', 'x')).rejects.toThrow(/ne peut pas/);
  });

  it('sans réponse de GitHub : dit quoi et pourquoi, sans accuser le jeton ni citer le navigateur', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    setToken('t');
    await expect(listSecrets('o/r')).rejects.toThrow(/^GitHub n’a pas répondu pour la lecture de la liste des secrets : vérifiez la connexion/);
  });

  it('explains missing permissions and triggers the collection on main', async () => {
    const calls: { url: string; body?: string }[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body as string });
      return url.includes('dispatches') ? new Response(null, { status: 204 }) : new Response('', { status: 403 });
    });
    setToken('t');
    await expect(listSecrets('o/r')).rejects.toThrow(/droits insuffisants/);
    await runCollect('o/r', true);
    expect(JSON.parse(calls[1].body!)).toEqual({ ref: 'main', inputs: { backfill: true } });
  });

  describe('#800: a device’s push subscription is a secret of its own', () => {
    it('is sealed into its slot, removed from it, and tried by a workflow; no other name passes', async () => {
      await sodium.ready;
      const pair = sodium.crypto_box_keypair();
      const calls: { method: string; url: string; body: string }[] = [];
      let gone = false;
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        calls.push({ method, url, body: String(init?.body ?? '') });
        if (url.endsWith('/public-key')) return new Response(JSON.stringify({ key: sodium.to_base64(pair.publicKey, sodium.base64_variants.ORIGINAL), key_id: 'k1' }));
        if (method === 'DELETE' && gone) return new Response('', { status: 404 });
        if (method === 'DELETE') gone = true;
        return new Response(null, { status: 204 });
      });
      setToken('github_pat_test');
      const value = '{"endpoint":"https://fcm.googleapis.com/fcm/send/fictif-1","keys":{"p256dh":"fictif","auth":"fictif"},"vapid":"cle-fictive"}';
      await putSecret('o/r', 'PUSH_SUBSCRIPTION_3', value);
      const put = calls.find((c) => c.method === 'PUT')!;
      expect(put.url).toBe('https://api.github.com/repos/o/r/actions/secrets/PUSH_SUBSCRIPTION_3');
      expect(calls.some((c) => c.body.includes('fictif') || c.body.includes('cle-fictive'))).toBe(false);
      const sealed = sodium.from_base64(JSON.parse(put.body).encrypted_value, sodium.base64_variants.ORIGINAL);
      expect(sodium.to_string(sodium.crypto_box_seal_open(sealed, pair.publicKey, pair.privateKey))).toBe(value);
      for (const name of ['PUSH_SUBSCRIPTION_0', 'PUSH_SUBSCRIPTION_7', 'PUSH_SUBSCRIPTION_', 'VAPID_PRIVATE_KEY']) await expect(putSecret('o/r', name, value), name).rejects.toThrow(/ne peut pas/);

      expect(await deletePushSecret('o/r', 'PUSH_SUBSCRIPTION_3')).toBe(true);
      expect(calls.at(-1)).toMatchObject({ method: 'DELETE', url: 'https://api.github.com/repos/o/r/actions/secrets/PUSH_SUBSCRIPTION_3' });
      expect(await deletePushSecret('o/r', 'PUSH_SUBSCRIPTION_3')).toBe(false); // already gone
      const before = calls.length;
      for (const name of ['INTUIS_PASSWORD', 'DATA_PASSPHRASE', 'WOOD_JSON', 'PUSH_SUBSCRIPTION_7']) await expect(deletePushSecret('o/r', name), name).rejects.toThrow(/ne peut pas/);
      expect(calls.length).toBe(before); // refused before any call

      await runPushTrial('o/r', 3);
      expect(calls.at(-1)).toMatchObject({ method: 'POST', url: 'https://api.github.com/repos/o/r/actions/workflows/notification-essai.yml/dispatches' });
      expect(JSON.parse(calls.at(-1)!.body)).toEqual({ ref: 'main', inputs: { emplacement: '3' } });
      for (const bad of [0, 7, 1.5, Number.NaN]) await expect(runPushTrial('o/r', bad), String(bad)).rejects.toThrow(/ne peut pas/);
    });
  });

  describe('#459: no household setting is ever written in clear', () => {
    const household = [...HOUSEHOLD_SECRETS, 'HOME_LOCATION_JSON'];
    const fakeGitHub = async (plain: Record<string, string>) => {
      await sodium.ready;
      const pair = sodium.crypto_box_keypair();
      const calls: { method: string; url: string; body: string }[] = [];
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        calls.push({ method, url, body: String(init?.body ?? '') });
        if (url.endsWith('/public-key')) return new Response(JSON.stringify({ key: sodium.to_base64(pair.publicKey, sodium.base64_variants.ORIGINAL), key_id: 'k1' }));
        const v = /\/actions\/variables\/([A-Z_]+)$/.exec(url)?.[1];
        const known = v !== undefined && Object.hasOwn(plain, v);
        if (v && method === 'GET') return known ? new Response(JSON.stringify({ name: v, value: plain[v] })) : new Response('', { status: 404 });
        if (v && method === 'DELETE') {
          if (!known) return new Response('', { status: 404 });
          delete plain[v];
        }
        return new Response(null, { status: 204 });
      });
      setToken('github_pat_test');
      const open = (c: { body: string }) =>
        sodium.to_string(
          sodium.crypto_box_seal_open(sodium.from_base64(JSON.parse(c.body).encrypted_value, sodium.base64_variants.ORIGINAL), pair.publicKey, pair.privateKey),
        );
      return { calls, open };
    };

    it('is a secret the app may write; the app writes no variable at all (#497)', async () => {
      for (const name of household) expect(APP_SECRETS.has(name), name).toBe(true);
      // #497: the shared contract and the cold alert joined the household settings
      expect([...HOUSEHOLD_SECRETS].sort()).toEqual(['COLD_ALERT_JSON', 'CONTRACT_JSON', 'STOPPED_ROOMS_JSON', 'WOOD_JSON']);
      const settings = await import('./settings');
      expect(Object.keys(settings).filter((k) => /variable/i.test(k) && !/plain/i.test(k))).toEqual([]);
    });

    it('is sealed into a secret, then the plaintext variable left is deleted', async () => {
      const value = '[{"room":"r1","from":"2025-07-01","reason":"retires","label":"Valeur-Secrete"}]';
      const { calls, open } = await fakeGitHub({ STOPPED_ROOMS_JSON: '[]' });
      expect(await saveHouseholdSecret('o/r', 'STOPPED_ROOMS_JSON', value)).toEqual({ removedPlain: true });
      expect(calls.filter((c) => !c.url.endsWith('/public-key')).map((c) => `${c.method} ${c.url}`)).toEqual([
        'PUT https://api.github.com/repos/o/r/actions/secrets/STOPPED_ROOMS_JSON',
        'DELETE https://api.github.com/repos/o/r/actions/variables/STOPPED_ROOMS_JSON',
      ]);
      expect(calls.some((c) => c.body.includes('Valeur-Secrete'))).toBe(false);
      expect(open(calls.find((c) => c.method === 'PUT')!)).toBe(value);
      expect(await saveHouseholdSecret('o/r', 'STOPPED_ROOMS_JSON', value)).toEqual({ removedPlain: false });
      await expect(saveHouseholdSecret('o/r', 'INTUIS_ROOM_CATEGORIES', value)).rejects.toThrow(/ne peut pas/);
    });

    it('#202: the plan of the house is sealed into the secret FLOOR_PLAN_JSON, never sent in clear', async () => {
      const value = '{"levels":[{"id":"rdc","rooms":[{"id":"p1","name":"Nom-Secret-77","x":0,"y":0,"w":4,"h":3}],"devices":[]}]}';
      const { calls, open } = await fakeGitHub({});
      await putSecret('o/r', 'FLOOR_PLAN_JSON', value);
      const put = calls.find((c) => c.method === 'PUT')!;
      expect(put.url).toBe('https://api.github.com/repos/o/r/actions/secrets/FLOOR_PLAN_JSON');
      expect(calls.some((c) => c.body.includes('Nom-Secret'))).toBe(false);
      expect(open(put)).toBe(value);
    });

    it('migrates a plaintext variable as it is, then deletes it; nothing to do without one', async () => {
      const old = '{"purchases":[{"day":"2025-10-01","steres":2,"species":"chene","moisture":20,"price":777}]}';
      const { calls, open } = await fakeGitHub({ WOOD_JSON: old });
      expect(await plainVariable('o/r', 'WOOD_JSON')).toBe(old);
      expect(await migratePlainVariable('o/r', 'WOOD_JSON')).toBe(true);
      expect(open(calls.find((c) => c.method === 'PUT')!)).toBe(old);
      const writes = calls.filter((c) => c.method !== 'GET');
      expect(writes.map((c) => `${c.method} ${c.url.replace('https://api.github.com/repos/o/r/actions/', '')}`)).toEqual(['PUT secrets/WOOD_JSON', 'DELETE variables/WOOD_JSON']);
      expect(await plainVariable('o/r', 'WOOD_JSON')).toBeNull();
      expect(await migratePlainVariable('o/r', 'WOOD_JSON')).toBe(false);
      await expect(plainVariable('o/r', 'INTUIS_ROOM_CATEGORIES')).rejects.toThrow(/ne peut pas/);
    });
  });

  it('shows the token expiry, estimated or unknown, and when to renew (S-1.12)', () => {
    const today = '2026-11-09';
    expect(expiryInfo({ credential: 'abc', expires: '2027-06-01', expires_estimated: true }, today)).toMatchObject({
      date: '2027-06-01',
      estimated: true,
      renew: false,
    });
    expect(expiryInfo({ credential: 'abc', expires: '2026-12-01' }, today)).toMatchObject({ renew: true, daysLeft: 22 });
    expect(expiryInfo({ credential: 'abc' }, today)).toMatchObject({ date: null, renew: false }); // « expiration inconnue »
    expect(expiryInfo({ credential: 'abc', auth_expired: true }, today)?.renew).toBe(true);
    expect(expiryInfo({ ok: '2026-11-09T04:00:00+00:00' }, today)).toBeNull(); // no tracked token (Intuis)
  });
});

describe('secrets form: field by field (#259)', () => {
  it('names only the invalid fields, with their label', () => {
    const bad = invalidFields([
      ['INTUIS_USERNAME', 'moi@example.fr'],
      ['ENEDIS_PRM', '123'],
      ['INTUIS_PASSWORD', 'secret'],
      ['ANTHROPIC_API_KEY', ''],
    ]);
    expect(bad).toEqual([{ name: 'ENEDIS_PRM', label: expect.any(String), error: expect.stringMatching(/14 chiffres/) }]);
    expect(bad[0].label).not.toBe('ENEDIS_PRM');
  });
});
