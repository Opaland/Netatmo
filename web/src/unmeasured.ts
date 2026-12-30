// #570: a cell for a device or usage without any reading there (unmeasuredIn): one word, never 0 nor a
// bare « — ». Apart from ui.ts so that the pure modules (anon.ts) write the same one.
export const UNMEASURED = 'non mesuré';
export const UNMEASURED_CELL = `<small class="muted">${UNMEASURED}</small>`;
