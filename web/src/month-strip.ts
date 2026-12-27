// Direction D (D139), « le mois en bandes »: the running month as one column a day. The days
// spent are stacked (heating in orange under hot water in blue), a dashed line says what a day was
// expected to cost on average at this date, and the days to come are hatched at the pace the
// projection of the verdict gives them. Pure: the caller (views/home.ts, monthStrip) gives the
// amount of each day, so that the columns add up to the amount the sentence above them says.

export interface StripDay {
  /** Day of the month, 1-based. */
  day: number;
  /** Heating (the stove's wood included when the verdict counts it), in the unit of the screen. */
  heating: number;
  /** Hot water, same unit. */
  water: number;
  /** #901: no reading that day (a missed collection): marked, so that it does not read as a day at zero. */
  missing?: boolean;
}

export interface StripModel {
  /** Days of the month. */
  days: number;
  /** One entry per day elapsed, in order (a day without a reading is 0, never skipped). */
  spent: StripDay[];
  /** Expected at this date, per day read (null: no reference). */
  expectedPerDay: number | null;
  /** What each day to come would cost for the month to end at the projection (null: none). */
  restPerDay: number | null;
  /** Top of the scale. */
  max: number;
}

/**
 * The model of the strip. `expected` is the amount expected at this date and `end` the projection
 * at the end of the month, both as the verdict gives them (null when it has none).
 */
export function stripModel(spent: StripDay[], days: number, expected: number | null, end: number | null): StripModel {
  const elapsed = spent.length;
  const total = spent.reduce((a, d) => a + d.heating + d.water, 0);
  // D172: nothing is expected of a day lost, so the average is over the days read
  const read = spent.filter((d) => !d.missing).length;
  const expectedPerDay = expected !== null && read > 0 ? expected / read : null;
  const left = days - elapsed;
  const restPerDay = end !== null && left > 0 ? Math.max(0, end - total) / left : null;
  const max = Math.max(...spent.map((d) => d.heating + d.water), expectedPerDay ?? 0, restPerDay ?? 0);
  return { days, spent, expectedPerDay, restPerDay, max: max > 0 ? max : 1 };
}

const W = 330;
const H = 96;
const TOP = 6;
const f = (n: number) => (Math.round(n * 10) / 10).toString();

/**
 * The strip as an inline SVG (role=img); colours come from style.css. `labelHtml` is read in its
 * place and is ALREADY escaped by the caller (esc of ui.ts: this module stays free of the DOM).
 */
export function stripSvg(m: StripModel, labelHtml: string, id = 'month-strip'): string {
  const step = W / m.days;
  const bw = Math.max(1, step - 3);
  const y = (v: number) => TOP + (H - TOP) * (1 - Math.min(v, m.max) / m.max);
  const parts: string[] = [];
  for (const d of m.spent) {
    const x = (d.day - 1) * step + 1.5;
    const yh = y(d.heating);
    const yw = y(d.heating + d.water);
    if (d.heating > 0) parts.push(`<rect class="h" x="${f(x)}" y="${f(yh)}" width="${f(bw)}" height="${f(H - yh)}" rx="2"/>`);
    // a hairline of paper between the two, when both are there
    // #905: the true height, no floor of one unit (a tiny amount drew a line bitten out of the
    // heating under it); the hairline is taken only from a box that can spare it, and an amount
    // under a third of a unit (a quarter of a pixel) draws nothing
    const full = yh - yw;
    const hw = full - (d.heating > 0 && full > 4 ? 1.5 : 0);
    if (d.water > 0 && full >= 0.3) parts.push(`<rect class="w" x="${f(x)}" y="${f(yw)}" width="${f(bw)}" height="${f(hw)}" rx="2"/>`);
    // #901: a short mark above the baseline where a day has no reading
    if (d.missing) parts.push(`<rect class="m" x="${f(x)}" y="${f(H - 5)}" width="${f(bw)}" height="2" rx="1"/>`);
  }
  if (m.restPerDay !== null) {
    const yr = y(m.restPerDay);
    for (let day = m.spent.length + 1; day <= m.days; day++) {
      parts.push(`<rect class="r" x="${f((day - 1) * step + 1.5)}" y="${f(yr)}" width="${f(bw)}" height="${f(Math.max(1, H - yr))}" rx="2" fill="url(#${id}-hatch)"/>`);
    }
  }
  if (m.expectedPerDay !== null && m.spent.length) {
    const ye = y(m.expectedPerDay);
    // across the whole month: the days to come are read against it too
    parts.push(`<line class="e" x1="0" x2="${W}" y1="${f(ye)}" y2="${f(ye)}"/>`);
  }
  parts.push(`<line class="b" x1="0" x2="${W}" y1="${H}" y2="${H}"/>`);
  return `<svg class="month-strip" id="${id}" viewBox="0 0 ${W} ${H + 1}" preserveAspectRatio="none" role="img" aria-label="${labelHtml}" data-total="${f(m.spent.reduce((a, d) => a + d.heating + d.water, 0))}"><defs><pattern id="${id}-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect class="k" width="1" height="5"/></pattern></defs>${parts.join('')}</svg>`;
}

/**
 * The days under the strip (1, 8, 15, 22 and the last), as HTML: a text inside the stretched SVG
 * would stretch with it. Decorative (the label of the strip says the amounts).
 */
export function stripTicks(m: StripModel): string {
  const ticks = [...new Set([1, 8, 15, 22, m.days])];
  return `<div class="month-strip-ticks" aria-hidden="true">${ticks
    .map((d) => `<span style="left:${f(((d - 0.5) / m.days) * 100)}%">${d}</span>`)
    .join('')}</div>`;
}
