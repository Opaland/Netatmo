// D99 (#692): French typography, applied once, where every template becomes HTML (trusted.ts `html`).
// The texts of the app are typed with ordinary spaces; the browser could then break the line just
// before « ? » or « % », after « « », or in the middle of « 1 000 ppm ». The space becomes a
// no-break one: thin before ? ! ; and in thousands, full before : % » and units, after «.
// Only the text changes, never a tag, an attribute, nor what is copied or read by a program
// (pre, code, textarea). So a text that does not go through `html` keeps its ordinary spaces: one
// written with `textContent` (call `frenchText`), the column names of the tables read as cards
// (`data-th`), the labels ECharts draws. `cutLines` (e2e/lib.mjs) counts what is left on every page.
const TOKEN = /<(pre|code|textarea|style|title)\b[\s\S]*?<\/\1\s*>|<[a-zA-Z/](?:"[^"]*"|'[^']*'|[^"'<>])*>|[^<]+|</g;
const THIN = '\u202f';
const FULL = '\u00a0';

export const frenchText = (t: string) =>
  t
    .replace(/ (?=[?!;])/g, THIN)
    .replace(/ (?=[:»%])/g, FULL)
    .replace(/≈ (?=\d)/g, `≈${FULL}`)
    .replace(/« /g, `«${FULL}`)
    .replace(/(\d) (?=\d{3}(?!\d))/g, `$1${THIN}`)
    .replace(/(\d) h (?=\d{2}(?!\d))/g, `$1${FULL}h${FULL}`)
    .replace(/(\d) (?=(?:%|€|°C|MWh|kWh|Wh|kVA|kW|W|ppm|km|m²|m³|min|h)(?![\p{L}\d]))/gu, `$1${FULL}`);

/** The text of an HTML string with the no-break spaces of French; its tags and code as they were. */
export const french = (html: string): string => html.replace(TOKEN, (m) => (m[0] === '<' ? m : frenchText(m)));
