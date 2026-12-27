// #753: the rooms and schedules cited by the AI's analysis become links built by the app.
import { describe, expect, it } from 'vitest';
import { votable } from './insight';
import { PLANNING_HREF, insightTargets, linkSplitter, splitLinks } from './insight-links';
import { renderMarkdown } from './markdown';

const ROOMS = [
  { id: 'r-salon', name: 'Salon', category: 'heating' },
  { id: 'r-ch1', name: 'Chambre', category: 'heating' },
  { id: 'r-ch2', name: 'Chambre enfant', category: 'heating' },
  { id: 'r-sdb', name: 'Salle de bain', category: 'heating' },
  { id: 'r-bureau', name: 'Bureau', category: 'heating' },
  { id: 'r-ce', name: 'Garage', category: 'water_heater' },
];
const targets = insightTargets(ROOMS, { 'Pièce A': 'Salon', 'Capteur A': 'Bureau' });
const links = (text: string) => splitLinks(text, targets).filter((s) => typeof s !== 'string');
const render = (md: string) => renderMarkdown(md, 3, linkSplitter(targets));

describe('insightTargets and splitLinks (#753)', () => {
  it('links each room cited, whatever its case, to its page, and keeps the text whole', () => {
    const text = 'Baisser la consigne de la salle de bain ; le Bureau et le SALON.';
    const parts = splitLinks(text, targets);
    expect(parts.map((p) => (typeof p === 'string' ? p : p.text)).join('')).toBe(text);
    expect(links(text)).toEqual([
      { text: 'salle de bain', href: '#piece-r-sdb' },
      { text: 'Bureau', href: '#piece-r-bureau' },
      { text: 'SALON', href: '#piece-r-salon' },
    ]);
  });

  it('#855 : « l’entrée d’air » et « votre séjour » ne citent pas une pièce, « Entrée » et « Séjour » si', () => {
    const own = insightTargets([{ id: 'r-e', name: 'Entrée' }, { id: 'r-s', name: 'Séjour' }]);
    const cited = (t: string) => splitLinks(t, own).filter((s) => typeof s !== 'string');
    expect(cited('Bouchez l’entrée d’air pendant votre séjour.')).toEqual([]);
    expect(cited('Le Séjour chauffe plus que l’Entrée.').map((s) => (s as { text: string }).text)).toEqual(['Séjour', 'Entrée']);
  });

  it('a name inside another: the longest one cited, never a piece of it', () => {
    expect(links('La Chambre enfant et la chambre.')).toEqual([
      { text: 'Chambre enfant', href: '#piece-r-ch2' },
      { text: 'chambre', href: '#piece-r-ch1' },
    ]);
    // whole words only: « Salons », « Salon-cuisine », « bureaux » cite no room
    expect(links('Les Salons, le Salon-cuisine et les bureaux.')).toEqual([]);
    // nor at the end of a word: « Grand-Salon », « sous-bureau », « antisalon »
    expect(links('Un Grand-Salon, un sous-bureau, un antisalon.')).toEqual([]);
  });

  it('an ambiguous name (two rooms, or a room and a schedule word) is never linked', () => {
    const t = insightTargets([
      { id: 'a', name: 'Chambre' },
      { id: 'b', name: 'chambre' },
      { id: 'c', name: 'Planning' },
      { id: 'd', name: 'Bureau' },
    ]);
    expect(t.map((x) => x.word)).not.toContain('Chambre');
    expect(t.map((x) => x.word.toLowerCase())).not.toContain('planning');
    expect(splitLinks('La chambre, le planning et le bureau.', t).filter((s) => typeof s !== 'string')).toEqual([
      { text: 'bureau', href: '#piece-d' },
    ]);
  });

  it('a pseudonym left in the text opens the room its name designates; the water heater under « Chauffe-eau »', () => {
    expect(links('La pièce A chauffe, le Capteur A mesure, le chauffe-eau aussi.')).toEqual([
      { text: 'pièce A', href: '#piece-r-salon' },
      { text: 'chauffe-eau', href: '#piece-r-ce' },
    ]);
  });

  it('the schedules: « planning », « relance » open Mes plannings', () => {
    expect(links('Vérifier la relance de 7 h et le planning du week-end.')).toEqual([
      { text: 'relance', href: PLANNING_HREF },
      { text: 'planning', href: PLANNING_HREF },
    ]);
    expect(PLANNING_HREF).toBe('#outils-plannings');
  });

  it('a hostile room id or name is encoded in the address, its regex characters taken as text', () => {
    const t = insightTargets([{ id: 'x" onclick="a', name: 'Salle (1)+' }]);
    expect(splitLinks('la salle (1)+ et la salle 1', t).filter((s) => typeof s !== 'string')).toEqual([
      { text: 'salle (1)+', href: '#piece-x%22%20onclick%3D%22a' },
    ]);
    // an id with no address (half a UTF-16 pair) and a name of the wrong type give no link, no exception
    const bad = insightTargets([{ id: '\ud83d', name: 'Salon' }, { id: 'b', name: 42 as unknown as string }]);
    expect(bad.map((x) => x.href)).toEqual(Array(4).fill(PLANNING_HREF));
  });
});

describe('renderMarkdown with the links of the app (#753)', () => {
  it('a cited room in bold becomes a link inside the bold, in paragraphs and list items', () => {
    expect(render('- Baisser la consigne de la **salle de bain**.')).toBe(
      '<ul><li>Baisser la consigne de la <strong><a class="link" href="#piece-r-sdb">salle de bain</a></strong>.</li></ul>',
    );
    expect(render('Le Bureau.')).toBe('<p>Le <a class="link" href="#piece-r-bureau">Bureau</a>.</p>');
  });

  it('headings keep their text: a link there would be a second title', () => {
    expect(render('## Le Salon')).toBe('<h3>Le Salon</h3>');
  });

  it('a hostile text stays text: tags, quotes, a link of its own and forged marks', () => {
    const out = render('<a href="javascript:x">Salon</a> "Bureau" <img src=x onerror=alert(1)> [Salon](https://x.y) 0');
    expect(out).not.toMatch(/<(img|script)|href="(javascript|https)/);
    expect(out).toContain('&lt;a href=&quot;javascript:x&quot;&gt;<a class="link" href="#piece-r-salon">Salon</a>&lt;/a&gt;');
    expect(out).toContain('&quot;<a class="link" href="#piece-r-bureau">Bureau</a>&quot;');
    expect(out).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(out).toContain('[<a class="link" href="#piece-r-salon">Salon</a>](https://x.y)');
    expect(out).not.toMatch(/[]|undefined/);
    // the only anchors are the app's
    expect([...out.matchAll(/<a /g)]).toHaveLength(3);
  });

  it('a hostile room name is escaped in the link text and its address', () => {
    const t = insightTargets([{ id: '"><img src=x>', name: '<b>Salon</b>' }]);
    const out = renderMarkdown('Le <b>Salon</b>.', 3, (s) => splitLinks(s, t));
    expect(out).toBe('<p>Le <a class="link" href="#piece-%22%3E%3Cimg%20src%3Dx%3E">&lt;b&gt;Salon&lt;/b&gt;</a>.</p>');
  });

  it('without links, the rendering is the one before #753', () => {
    expect(renderMarkdown('Le **Salon**.')).toBe('<p>Le <strong>Salon</strong>.</p>');
  });
});

describe('votable (#753, D134)', () => {
  it('a month can be voted on, the demo example cannot', () => {
    expect(votable('2026-11')).toBe(true);
    expect(votable('exemple')).toBe(false);
    expect(votable('2026-11-01')).toBe(false);
  });
});
