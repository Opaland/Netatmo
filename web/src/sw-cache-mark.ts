// #1164: past 4 s the service worker answers with its copy (vite.config.ts, NetworkFirst): the app must
// know it, or a new `meta` beside a year of yesterday passes for a complete reading (data.ts).
export const FROM_CACHE = 'x-from-cache';

/** Marks the answers taken from the cache; the entries kept there are not changed. Workbox copies the
 * SOURCE of this function into sw.js: nothing from outside it (hence the name written again), and an
 * arrow function, not a method (reading.test.ts runs the copy). */
export const cacheMark = {
  cachedResponseWillBeUsed: async ({ cachedResponse }: { cachedResponse?: Response }) => {
    if (!cachedResponse) return null;
    const headers = new Headers(cachedResponse.headers);
    headers.set('x-from-cache', '1');
    return new Response(cachedResponse.body, { status: cachedResponse.status, statusText: cachedResponse.statusText, headers });
  },
};

export const isFromCache = (resp: Response): boolean => resp.headers.get(FROM_CACHE) === '1';
