/**
 * Once what was just written on the page is on the screen: to call before a work that holds the page (an
 * Argon2id derivation). Two frames: the first is drawn when the second begins. A page not shown (another
 * tab in front) draws none: it does not wait for them.
 */
export const painted = (): Promise<void> =>
  new Promise((done) => {
    const late = setTimeout(done, 250);
    globalThis.requestAnimationFrame?.(() => requestAnimationFrame(() => (clearTimeout(late), done())));
  });
