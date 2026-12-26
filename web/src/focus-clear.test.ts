// #594, then the stacked tables of #914 (WCAG 2.4.11): a focused element taller than the screen
// whose top is under the fixed tab bar is brought up. WebKit does not scroll to an element that is
// partly on screen: the walk `e2e:clavier` met it only now and then, so the geometry is set here.
// Numbers measured on « Pièces » (WebKit, 360 × 896): the table is 1 841 px high, its top at 815.
// No DOM here: the few members `keepFocusClear` reads are stubbed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepFocusClear } from './ui';

// app.ts, imported by ui.ts, asks for the root element as it loads
vi.hoisted(() => {
  (globalThis as { document?: unknown }).document = { getElementById: () => null };
});

afterEach(() => vi.unstubAllGlobals());

const VIEWPORT = 896;
const TAB_BAR = 84; // scroll-padding-bottom of style.css on a phone
const RING = 5; // 3 px of outline, 2 px of offset

/** Focus an element at `top`, `height` high, and give back the scrolls asked of the page. */
function focusAt(top: number, height: number): number[] {
  const scrolls: number[] = [];
  class Element {
    parentElement = null;
    closest = () => null;
    getBoundingClientRect = () => ({ top, bottom: top + height, height });
  }
  const el = new Element();
  const root = {};
  vi.stubGlobal('HTMLElement', Element);
  vi.stubGlobal('document', { body: {}, documentElement: root });
  vi.stubGlobal('window', { innerHeight: VIEWPORT, scrollBy: (_x: number, y: number) => scrolls.push(y) });
  vi.stubGlobal('getComputedStyle', (n: unknown) =>
    n === root
      ? { scrollPaddingTop: 'auto', scrollPaddingBottom: `${TAB_BAR}px` }
      : { outlineStyle: 'solid', outlineWidth: '3px', outlineOffset: '2px', position: 'static' },
  );
  keepFocusClear({ target: el } as unknown as FocusEvent);
  return scrolls;
}

describe('keepFocusClear, the page under the tab bar', () => {
  it('brings up a table taller than the screen whose top is under the bar', () => {
    expect(focusAt(815, 1841)).toEqual([815 - RING]);
  });

  it('brings it up too when what shows of it is mostly under the bar', () => {
    expect(focusAt(760, 1841)).toEqual([760 - RING]); // 47 px clear of the bar, 89 under it
  });

  it('leaves it where it is when what shows of it is mostly clear of the bar', () => {
    expect(focusAt(600, 1841)).toEqual([]);
    expect(focusAt(RING, 1841)).toEqual([]);
  });

  it('still moves a small element by what the bar covers, and a passed one back down', () => {
    expect(focusAt(800, 40)).toEqual([840 - (VIEWPORT - TAB_BAR - RING)]);
    expect(focusAt(-300, 1841)).toEqual([-300 - RING]);
  });
});
