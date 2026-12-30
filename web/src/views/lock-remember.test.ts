// « Rester connecté » unticked: a key remembered earlier (its opening failed for another reason
// than a wrong passphrase, so it was kept) is forgotten.
import { afterEach, describe, expect, it, vi } from 'vitest';

const data = vi.hoisted(() => ({
  unlock: vi.fn(async () => ({}) as CryptoKey),
  load: vi.fn(async () => {
    throw new Error('HTTP 503');
  }),
  rememberKey: vi.fn(async () => undefined),
  forgetKeys: vi.fn(async () => undefined),
}));
vi.mock('../data', async (original) => ({ ...(await original<typeof import('../data')>()), ...data }));
vi.mock('../app', () => ({ app: { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] }, rerender: () => undefined, setDataset: () => undefined }));
vi.mock('../charts', () => ({ disposeAll: () => undefined, escapeHtml: (s: string) => s }));
vi.mock('../sealed-notes', () => ({ hideUnreadableNotes: () => undefined, showUnreadableNotes: () => undefined }));
vi.mock('../reveal', () => ({ bindReveal: () => undefined, hideSecrets: () => undefined, revealButton: () => '' }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/** The lock screen on a fake page; returns what sends the passphrase form, and the demo button. */
async function lockScreen(ticked: boolean) {
  const listeners = new Map<string, (e: unknown) => unknown>();
  const elements = new Map<string, object>();
  const element = (id: string) => {
    if (!elements.has(id))
      elements.set(id, { value: 'phrase', checked: ticked, dataset: {}, focus: () => undefined, closest: () => null, addEventListener: (type: string, fn: (e: unknown) => unknown) => listeners.set(`${id} ${type}`, fn) });
    return elements.get(id)!;
  };
  vi.stubGlobal('document', { baseURI: 'https://exemple.test/', title: '', getElementById: element });
  vi.stubGlobal('location', { hash: '', hostname: 'exemple.test', protocol: 'https:' });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
  vi.stubGlobal('window', { isSecureContext: true, addEventListener: () => undefined });
  const { renderLock } = await import('./lock');
  renderLock();
  return {
    send: () => listeners.get('unlock submit')!({ preventDefault: () => undefined, currentTarget: {} }),
    demo: () => listeners.get('demo click')!({}),
  };
}

describe('« Rester connecté » décoché : la clé gardée auparavant est oubliée', () => {
  it('décoché à l’envoi de la phrase de passe, même si l’ouverture échoue', async () => {
    const lock = await lockScreen(false);
    await lock.send();
    expect(data.forgetKeys).toHaveBeenCalled();
    expect(data.rememberKey).not.toHaveBeenCalled();
  });
  it('coché : rien n’est oublié', async () => {
    const lock = await lockScreen(true);
    await lock.send();
    expect(data.rememberKey).toHaveBeenCalled();
    expect(data.forgetKeys).not.toHaveBeenCalled();
  });
  it('la démonstration ne touche pas à la clé des vraies données', async () => {
    const lock = await lockScreen(false);
    lock.demo();
    await vi.waitFor(() => expect(data.load).toHaveBeenCalled());
    expect(data.forgetKeys).not.toHaveBeenCalled();
  });
});
