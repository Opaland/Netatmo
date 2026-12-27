import { describe, expect, it } from 'vitest';
import { html } from './trusted';
import { french } from './typography';

/** Thin no-break space written _, full one written ~. */
const seen = (s: string) => french(s).replace(/\u202f/g, '_').replace(/\u00a0/g, '~');

describe('typographie française (D99, #692)', () => {
  it('la ligne ne se coupe plus avant une ponctuation, dans un guillemet, dans un nombre', () => {
    expect(seen('<p>Quelle offre coûte le moins ?</p>')).toBe('<p>Quelle offre coûte le moins_?</p>');
    expect(seen('Compté : « Veille » ; 12 % !')).toBe('Compté~: «~Veille~»_; 12~%_!');
    expect(seen('5 sur 29 dépassent 1 000 ppm')).toBe('5 sur 29 dépassent 1_000~ppm');
    expect(seen('de 22 h 30 à 6 h')).toBe('de 22~h~30 à 6~h');
    expect(seen('1 234 567 kWh, 20 °C, 12 h à 14 h')).toBe('1_234_567~kWh, 20~°C, 12~h à 14~h');
  });
  it('de part et d’autre d’une balise aussi', () => {
    expect(seen('<strong>49</strong> % et « <a href="#x">Pièces</a> » : fin')).toBe('<strong>49</strong>~% et «~<a href="#x">Pièces</a>~»~: fin');
  });
  it('un mot qui commence comme une unité, une date, un numéro ne bougent pas', () => {
    for (const s of ['12 heures', '3 watts', 'le 8 nov. 2026', '4 minutes', 'du 1 au 12']) expect(seen(s)).toBe(s);
  });
  it('ni les balises, ni leurs attributs, ni ce qui se copie', () => {
    for (const s of ['<a title="a : b > c ?" href="#x">x</a>', '<code>a : 1 000 ?</code>', '<pre class="x">{"a" : 12 %}</pre>', '<textarea>a ?</textarea>', "<i data-x='1 000 ; 2'></i>"]) expect(seen(s)).toBe(s);
    expect(seen('<codex>a ?</codex>')).toBe('<codex>a_?</codex>');
  });
  it('un « < » isolé, un texte déjà juste, deux passages : rien de plus', () => {
    expect(seen('3 < 4 ?')).toBe('3 < 4_?');
    const once = french('Où ? « ici » : 1 000 %');
    expect(french(once)).toBe(once);
    expect(french('&amp; &lt; &nbsp;?')).toBe('&amp; &lt; &nbsp;?');
  });
  it('tout le HTML de l’application y passe', () => {
    expect(html`<p>${'Vraiment'} ?</p>`).toBe('<p>Vraiment\u202f?</p>');
  });
});
