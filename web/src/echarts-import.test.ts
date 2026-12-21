// #841: « ECharts n'est importé que par charts.ts » (CONTRIBUTING.md §2, AGENTS.md §8). ECharts has
// its own chunk, loaded at the first chart: `charts.ts` loads `echarts-lib.ts` with `import()`, and
// only `echarts-lib.ts` imports `echarts`. A static import of `echarts/core` from a view already
// loaded on demand would not be seen by the size budget (scripts/size-budget.mjs): this test is the
// guard. A type-only import (`import type`, `typeof import()`) is erased by the compiler and changes
// no chunk: it is allowed (proposed, to confirm, #841).
import { describe, expect, it } from 'vitest';

const fsName = 'node:fs';
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsName)) as {
  readFileSync: (u: URL, enc: 'utf8') => string;
  readdirSync: (u: URL, o: { recursive: true }) => string[];
};
const src = new URL('./', import.meta.url);
const FILES = readdirSync(src, { recursive: true })
  .map((f) => f.replaceAll('\\', '/'))
  .filter((f) => /\.(ts|mts|js|mjs)$/.test(f) && !/\.test\.ts$/.test(f) && !f.startsWith('__fixtures__/'));
const code = (f: string) =>
  readFileSync(new URL(f, src), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

/**
 * The modules a file loads at run time: static imports and re-exports (not `import type` /
 * `export type`), dynamic `import()` (not `typeof import()`), side-effect imports.
 */
function runtimeImports(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/(?:^|[;\s}])(import|export)\s+(type\s+)?(?:[^'"`;]*?\sfrom\s*)?['"]([^'"]+)['"]/g)) if (!m[2]) found.push(m[3]);
  for (const m of text.matchAll(/(typeof\s+)?\bimport\s*\(\s*['"`]([^'"`]+)['"`]/g)) if (!m[1]) found.push(m[2]);
  for (const m of text.matchAll(/\brequire\s*\(\s*['"`]([^'"`]+)['"`]/g)) found.push(m[1]);
  return found;
}
const isEcharts = (spec: string) => spec === 'echarts' || spec.startsWith('echarts/') || spec === 'zrender' || spec.startsWith('zrender/');
const isLib = (spec: string) => /(^|\/)echarts-lib(\.[cm]?[jt]s)?$/.test(spec);

describe('#841 : ECharts n’est chargé que par charts.ts, dans son propre morceau', () => {
  it('le lecteur d’imports voit les formes qui chargent et laisse les types', () => {
    const seen = runtimeImports(`import { init } from 'echarts/core';
import 'echarts/renderers';
export { use } from "echarts/core";
import type { ECharts } from 'echarts/core';
type Lib = typeof import('./echarts-lib');
const lib = () => import('./echarts-lib');
import {
  a,
  b,
} from './echarts-lib';`);
    expect(seen).toEqual(['echarts/core', 'echarts/renderers', 'echarts/core', './echarts-lib', './echarts-lib']);
  });

  it('les fichiers lus comprennent charts.ts, echarts-lib.ts et les vues', () => {
    for (const f of ['charts.ts', 'echarts-lib.ts', 'views/etat.ts']) expect(FILES).toContain(f);
  });

  it('seul echarts-lib.ts importe echarts', () => {
    const elsewhere = FILES.filter((f) => f !== 'echarts-lib.ts' && runtimeImports(code(f)).some(isEcharts));
    expect(elsewhere).toEqual([]);
    expect(runtimeImports(code('echarts-lib.ts')).some(isEcharts)).toBe(true);
  });

  it('seul charts.ts charge echarts-lib.ts, et à la demande (import())', () => {
    const elsewhere = FILES.filter((f) => f !== 'charts.ts' && runtimeImports(code(f)).some(isLib));
    expect(elsewhere).toEqual([]);
    const charts = code('charts.ts');
    expect(runtimeImports(charts).filter(isLib).length).toBeGreaterThan(0);
    // never statically: the chunk would join the first screen
    expect(charts).not.toMatch(/^\s*(import|export)\s+(?!type\b)[^;]*?from\s*['"][^'"]*echarts-lib['"]/m);
  });
});
