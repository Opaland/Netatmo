// #1190: the network back (or the theme of the system) does not redraw a form filled and not saved.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asideRedraw, unsaved } from './unsaved';

const input = (value: string, defaultValue = '', type = 'text') => ({ tagName: 'INPUT', type, value, defaultValue, closest: () => null as object | null });
const box = (checked: boolean, defaultChecked: boolean) => ({ tagName: 'INPUT', type: 'checkbox', checked, defaultChecked, value: 'on', defaultValue: '' });
const list = (...options: { selected: boolean; defaultSelected?: boolean; disabled?: boolean }[]) => ({ tagName: 'SELECT', options });
const is = (f: object) => unsaved(f as HTMLInputElement);

/** The page: its fields, the one with the focus, and the events it receives. */
class Page extends EventTarget {
  fields: object[] = [];
  querySelectorAll = () => this.fields;
  contains = (f: object) => this.fields.includes(f);
}
const settle = () => new Promise((done) => setTimeout(done, 5));

describe('#1190 une saisie non enregistrée', () => {
  it('se lit sur le champ, comparé à ce que la page a dessiné', () => {
    expect([is(input('7')), is(input('7', '7')), is(input('', '7'))]).toEqual([true, false, true]);
    expect([is(box(true, false)), is(box(true, true)), is(box(false, true))]).toEqual([true, false, true]);
    expect(is(list({ selected: true }, { selected: false }))).toBe(false);
    expect(is(list({ selected: false }, { selected: true }))).toBe(true);
    expect(is(list({ selected: false }, { selected: true, defaultSelected: true }))).toBe(false);
    expect(is(list({ selected: false, disabled: true }, { selected: true }))).toBe(false);
    expect(is(list())).toBe(false);
  });
});

describe('#1190 un redessin non demandé', () => {
  let page: Page;
  let draw: ReturnType<typeof vi.fn<() => void>>;
  let aside: ReturnType<typeof asideRedraw>;
  const focus = (f: object | null) => vi.stubGlobal('document', { activeElement: f });
  const type = (...fields: object[]) => {
    page.fields = fields;
    page.dispatchEvent(new Event('input'));
  };
  const leave = async (event = 'focusout') => {
    focus(null);
    page.dispatchEvent(new Event(event));
    await settle();
  };
  beforeEach(() => {
    page = new Page();
    focus(null);
    draw = vi.fn(() => aside.drawn());
    aside = asideRedraw(page as unknown as HTMLElement, draw);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('a lieu tout de suite quand rien n’est saisi, même si la page a posé une valeur elle-même', () => {
    page.fields = [input('posé par la page')];
    aside.ask();
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('attend la fin de la frappe, même sans rien à perdre', async () => {
    const field = input('');
    page.fields = [field];
    focus(field);
    aside.ask();
    expect(draw).not.toHaveBeenCalled();
    await leave();
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('champ quitté : attend tant que le formulaire n’est ni enregistré ni vidé, puis a lieu une fois', async () => {
    const [steres, price] = [input('7'), input('480')];
    type(steres, price);
    focus(price);
    aside.ask();
    aside.ask(); // the network flickers: one redraw waits, not two
    await leave();
    await leave('click');
    expect(draw).not.toHaveBeenCalled();
    steres.value = price.value = '';
    await leave();
    expect(draw).toHaveBeenCalledTimes(1);
    await leave();
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('un formulaire enregistré par un bouton, sa carte redessinée seule : le clic suffit', async () => {
    type(input('7'));
    aside.ask();
    page.fields = [input('')];
    await leave('click');
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('un simulateur garde chaque frappe : une fois le champ quitté, rien ne retient le redessin', async () => {
    const field = { ...input('0.21', '0.20'), closest: (s: string) => (s === '[data-live]' ? {} : null) };
    type(field);
    focus(field);
    aside.ask();
    expect(draw).not.toHaveBeenCalled();
    await leave();
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('un autre redessin (enregistrement, autre page) a déjà tout montré : rien n’attend plus', async () => {
    type(input('7'));
    aside.ask();
    aside.drawn();
    page.fields = [];
    await leave();
    expect(draw).not.toHaveBeenCalled();
    aside.ask();
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('une liste ouverte par ce geste ne se ferme pas sous le doigt', async () => {
    const choice = { ...list({ selected: true }) };
    type(input('7'));
    aside.ask();
    page.fields = [choice];
    focus(choice);
    page.dispatchEvent(new Event('click'));
    await settle();
    expect(draw).not.toHaveBeenCalled();
    await leave();
    expect(draw).toHaveBeenCalledTimes(1);
  });
});
