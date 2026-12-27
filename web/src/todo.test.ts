import { describe, expect, it } from 'vitest';
import { budgetItem, daysSpan, namesList, offlineItem, orderTodo, renewItem, TODO_RANK, type TodoItem } from './todo';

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

  it('the gain comes last, and gives way to four rows more urgent (D166)', () => {
    const urgent = [item('tariff', TODO_RANK.tariff), item('cold', TODO_RANK.cold), item('renew', TODO_RANK.renew)];
    expect(orderTodo([item('gains', TODO_RANK.gains), ...urgent]).map((x) => x.key)).toEqual(['cold', 'renew', 'tariff', 'gains']);
    expect(orderTodo([item('gains', TODO_RANK.gains), item('offline', TODO_RANK.offline), ...urgent]).map((x) => x.key)).toEqual(['cold', 'offline', 'renew', 'tariff']);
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
    // #910: beyond one source, the names only (three sentences ran over four lines at 360 px)
    expect(two.sub).toBe('Analyse IA et Linky.');
    expect(renewItem(['Linky : expire le 12 nov.'], '#s')!.sub).toBe('Linky : expire le 12 nov.');
  });

  it('names are joined as a sentence', () => {
    expect([namesList([]), namesList(['A']), namesList(['A', 'B']), namesList(['A', 'B', 'C'])]).toEqual(['', 'A', 'A et B', 'A, B et C']);
  });

  it('rooms cold for different lengths are said as a span, never as the longest for all', () => {
    expect([daysSpan([1]), daysSpan([3, 3]), daysSpan([9, 2])]).toEqual(['1 jour', '3 jours', '2 à 9 jours']);
  });

  it('the items carry their rank and state: a room out of reach before a token', () => {
    const off = offlineItem([{ name: 'A', since: '5 nov.', href: '#a' }, { name: 'B', since: '5 nov.', href: '#b' }], '#pieces')!;
    const renew = renewItem(['Linky : expire le 12 nov.'], '#s')!;
    expect([off.state, renew.state, off.title, off.href]).toEqual(['warn', 'warn', '2 radiateurs hors ligne', '#pieces']);
    expect(orderTodo([renew, off]).map((x) => x.key)).toEqual(['offline', 'renew']);
    expect(orderTodo([item('b', 1), item('a', 1)]).map((x) => x.key)).toEqual(['a', 'b']);
  });

  it('#801: a budget exceeded in projection is one row, after what is urgent, with its scope named', () => {
    const home = budgetItem({ year: 2026, scope: 'home', projected: 2750.4, budget: 2600 }, '#outils-mensualites');
    expect(home.rank).toBeGreaterThan(TODO_RANK.tariff);
    expect(home.state).toBe('warn');
    expect(home.title).toBe('Budget 2026 dépassé en projection');
    expect(home.sub.replace(/[\u00a0\u202f]/g, ' ')).toBe('Facture du logement, abonnement compris : ≈ 2 750 € prévus pour un budget de 2 600 €.');
    expect(home.href).toBe('#outils-mensualites');
    const heat = budgetItem({ year: 2026, scope: 'heat', projected: 1200, budget: 1000 }, '#x');
    expect(heat.sub.replace(/[\u00a0\u202f]/g, ' ')).toBe('Chauffage et eau chaude, hors abonnement : ≈ 1 200 € prévus pour un budget de 1 000 €.');
    expect(orderTodo([home, { ...home, key: 'cold', rank: TODO_RANK.cold }]).map((x) => x.key)).toEqual(['cold', 'budget']);
  });
});
