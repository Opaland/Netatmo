import { describe, expect, it } from 'vitest';
import { namesList, offlineItem, orderTodo, renewItem, TODO_RANK, type TodoItem } from './todo';

const item = (key: string, rank: number, title = key): TodoItem => ({ key, rank, state: 'info', title, sub: '', href: '#x' });

describe('« À faire » (D140)', () => {
  it('lists what is urgent first, whatever the order the sources answer in', () => {
    expect(orderTodo([item('tariff', TODO_RANK.tariff), item('cold', TODO_RANK.cold), item('renew', TODO_RANK.renew), item('offline', TODO_RANK.offline)]).map((x) => x.key)).toEqual([
      'cold',
      'offline',
      'renew',
      'tariff',
    ]);
  });

  it('a source that speaks again replaces its item instead of adding a second one', () => {
    const out = orderTodo([item('tariff', 4, 'old'), item('cold', 1), item('tariff', 4, 'new')]);
    expect(out.map((x) => x.title)).toEqual(['cold', 'new']);
  });

  it('one room out of reach goes to its page and is named with its date', () => {
    const one = offlineItem([{ name: 'Chambre enfant', since: '5 nov.', href: '#piece-1' }], '#pieces')!;
    expect(one.title).toBe('Radiateur hors ligne');
    expect(one.sub).toBe('Chambre enfant, depuis le 5 nov.');
    expect(one.href).toBe('#piece-1');
  });

  it('several rooms out of reach are one item, all named, to the list of rooms', () => {
    const many = offlineItem(
      [
        { name: 'Salon', since: '5 nov.', href: '#a' },
        { name: 'Bureau', since: '6 nov.', href: '#b' },
        { name: 'Cuisine', since: '6 nov.', href: '#c' },
      ],
      '#pieces',
    )!;
    expect(many.title).toBe('3 radiateurs hors ligne');
    expect(many.sub).toBe('Salon, Bureau et Cuisine');
    expect(many.href).toBe('#pieces');
    expect(offlineItem([], '#pieces')).toBeNull();
  });

  it('the tokens to renew are one item that names each source', () => {
    expect(renewItem([], '#s')).toBeNull();
    expect(renewItem(['Linky : expire le 12 nov.'], '#s')!.title).toBe('Renouveler un jeton');
    const two = renewItem(['Analyse IA : refusé par la source', 'Linky : expire le 12 nov. (date estimée)'], '#s')!;
    expect(two.title).toBe('Renouveler 2 jetons');
    expect(two.sub).toBe('Analyse IA : refusé par la source ; Linky : expire le 12 nov. (date estimée).');
  });

  it('names are joined as a sentence', () => {
    expect([namesList([]), namesList(['A']), namesList(['A', 'B']), namesList(['A', 'B', 'C'])]).toEqual(['', 'A', 'A et B', 'A, B et C']);
  });
});
