// #937: the one ResizeObserver of the app never has an observation skipped (« ResizeObserver loop
// completed with undelivered notifications », WebKit). No DOM here: an element is a stand-in, the
// observer and the animation frames are fakes that keep the order of what was asked of them. The
// real loop of the two engines is played in e2e/demo.mjs (« observateurs »).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Entry = { target: Element; contentRect: { width: number; height: number } };

class FakeObserver {
  static all: FakeObserver[] = [];
  observed = new Set<Element>();
  constructor(readonly cb: (entries: Entry[]) => void) {
    FakeObserver.all.push(this);
  }
  observe(el: Element) {
    if (!inFrame) outsideFrame.push(el);
    this.observed.add(el);
  }
  unobserve(el: Element) {
    this.observed.delete(el);
  }
  disconnect() {
    this.observed.clear();
  }
  /** What the browser does: reports the observed elements among `sizes`. */
  tell(sizes: [Element, number, number][]) {
    this.cb(sizes.filter(([el]) => this.observed.has(el)).map(([target, width, height]) => ({ target, contentRect: { width, height } })));
  }
}

let frames: (() => void)[] = [];
let inFrame = false;
let outsideFrame: Element[] = [];
/** Runs the animation frames asked so far. */
function frame() {
  const run = frames;
  frames = [];
  inFrame = true;
  for (const f of run) f();
  inFrame = false;
}
const element = () => ({}) as Element;
const load = () => import('./resize-watch');
const only = () => {
  expect(FakeObserver.all).toHaveLength(1);
  return FakeObserver.all[0];
};

beforeEach(() => {
  vi.resetModules();
  FakeObserver.all = [];
  frames = [];
  outsideFrame = [];
  vi.stubGlobal('ResizeObserver', FakeObserver);
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f));
});
afterEach(() => vi.unstubAllGlobals());

describe('watchSize (#937)', () => {
  it('observes at an animation frame, never when asked', async () => {
    const { watchSize } = await load();
    const [a, b] = [element(), element()];
    watchSize(a, () => {});
    watchSize(b, () => {});
    expect(FakeObserver.all).toHaveLength(0);
    expect(frames).toHaveLength(1); // one frame for both
    frame();
    expect([...only().observed]).toEqual([a, b]);
    expect(outsideFrame).toEqual([]);
  });

  it('runs the handlers of a change with nothing observed, and observes again at the next frame', async () => {
    const { watchSize } = await load();
    const [a, b] = [element(), element()];
    const seen: string[] = [];
    watchSize(a, () => seen.push(`a, ${only().observed.size} observed`));
    watchSize(b, () => seen.push(`b, ${only().observed.size} observed`));
    frame();
    only().tell([
      [a, 300, 200],
      [b, 300, 100],
    ]);
    // the first report of an element is a change: its handler runs, as with a bare observer
    expect(seen).toEqual(['a, 0 observed', 'b, 0 observed']);
    expect(only().observed.size).toBe(0);
    frame();
    expect([...only().observed]).toEqual([a, b]);
    expect(outsideFrame).toEqual([]);
  });

  it('a report without a change runs no handler and keeps observing', async () => {
    const { watchSize } = await load();
    const a = element();
    const handler = vi.fn();
    watchSize(a, handler);
    frame();
    only().tell([[a, 300, 200]]);
    frame();
    // what follows observing again: the same size
    only().tell([[a, 300, 200]]);
    expect(handler).toHaveBeenCalledTimes(1);
    expect([...only().observed]).toEqual([a]);
    expect(frames).toHaveLength(0);
  });

  it('a size that changed while nothing was observed is told at the next frame', async () => {
    const { watchSize } = await load();
    const [a, b] = [element(), element()];
    const [onA, onB] = [vi.fn(), vi.fn()];
    watchSize(a, onA);
    watchSize(b, onB);
    frame();
    only().tell([
      [a, 300, 200],
      [b, 300, 100],
    ]);
    frame();
    only().tell([
      [a, 300, 200],
      [b, 300, 100],
    ]);
    // a alone changes: b is not observed while a's handler runs, and changes meanwhile
    only().tell([[a, 320, 200]]);
    expect([onA.mock.calls.length, onB.mock.calls.length]).toEqual([2, 1]);
    expect(only().observed.size).toBe(0);
    frame();
    only().tell([
      [a, 320, 200],
      [b, 320, 100],
    ]);
    expect([onA.mock.calls.length, onB.mock.calls.length]).toEqual([2, 2]);
  });

  it('unwatchSize stops observing at once, also from the handler of another element', async () => {
    const { watchSize, unwatchSize, watchedSizes } = await load();
    const [a, b, c] = [element(), element(), element()];
    const onB = vi.fn();
    watchSize(a, () => unwatchSize(b));
    watchSize(b, onB);
    watchSize(c, () => {});
    frame();
    unwatchSize(c);
    expect([...only().observed]).toEqual([a, b]);
    only().tell([
      [a, 300, 200],
      [b, 300, 100],
    ]);
    expect(onB).not.toHaveBeenCalled();
    expect(watchedSizes()).toBe(1);
    frame();
    expect([...only().observed]).toEqual([a]);
  });

  it('watching an element again replaces its handler, without a second observation', async () => {
    const { watchSize, watchedSizes } = await load();
    const a = element();
    const [first, second] = [vi.fn(), vi.fn()];
    watchSize(a, first);
    frame();
    watchSize(a, second);
    expect(frames).toHaveLength(0);
    expect(watchedSizes()).toBe(1);
    only().tell([[a, 300, 200]]);
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([0, 1]);
  });

  it('does nothing where there is no ResizeObserver', async () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const { watchSize, watchedSizes } = await load();
    watchSize(element(), () => {});
    expect(watchedSizes()).toBe(0);
    expect(frames).toHaveLength(0);
  });
});

describe('#937 : un seul ResizeObserver dans l’application (AGENTS.md §5)', () => {
  it('seul resize-watch.ts en crée un', async () => {
    const fsName = 'node:fs';
    const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsName)) as {
      readFileSync: (u: URL, enc: 'utf8') => string;
      readdirSync: (u: URL, o: { recursive: true }) => string[];
    };
    const src = new URL('./', import.meta.url);
    const files = readdirSync(src, { recursive: true })
      .map((f) => f.replaceAll('\\', '/'))
      .filter((f) => /\.(ts|mts|js|mjs)$/.test(f) && !/\.test\.ts$/.test(f));
    for (const f of ['charts.ts', 'tabbar.ts', 'plan-text.ts', 'views/etat.ts']) expect(files).toContain(f);
    const creates = files.filter((f) => /new\s+ResizeObserver\b/.test(readFileSync(new URL(f, src), 'utf8')));
    expect(creates).toEqual(['resize-watch.ts']);
  });
});
