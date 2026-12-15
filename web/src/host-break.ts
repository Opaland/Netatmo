/**
 * A host name (« opaland.github.io ») is one word for the browser: with large text and a narrow
 * column, overflow-wrap breaks it anywhere, in the middle of « github » (live-site sweep of
 * 15/12/2026, Paramètres › Sécurité and À propos). It may now break only after its dots.
 * Takes text already escaped: a dot is never part of an HTML entity.
 */
export const breakAtDots = (escaped: string): string => escaped.replace(/\./g, '.<wbr>');
