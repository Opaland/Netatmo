// #361: the local gate reads its steps from ci.yml (never a second list), the e2e refuse a stale
// dist/, and the commit hook recognises a `git commit`.
import { describe, expect, it } from 'vitest';

type Step = { job: string; dir: string; cmd: string };
const load = async <T>(rel: string): Promise<T> => (await import(/* @vite-ignore */ new URL(rel, import.meta.url).href)) as T;
const fsName = 'node:fs';
const fs = (await import(/* @vite-ignore */ fsName)) as {
  readFileSync: (u: URL, enc: 'utf8') => string;
  mkdtempSync: (p: string) => string;
  mkdirSync: (p: string, o: { recursive: boolean }) => void;
  writeFileSync: (p: string, s: string) => void;
  utimesSync: (p: string, a: number, m: number) => void;
  rmSync: (p: string, o: { recursive: boolean; force: boolean }) => void;
};
const osName = 'node:os';
const { tmpdir } = (await import(/* @vite-ignore */ osName)) as { tmpdir: () => string };

type Say = { start: (s: Step) => void; out: (b: unknown) => void };
type Play = (s: Step, slot: number, live: boolean) => Promise<{ code: number; out: unknown }>;
const { gateSteps, ciSteps, JOBS, gateGroups, atOnce, playGroups } = await load<{
  gateGroups: (steps: Step[]) => Step[][];
  atOnce: (env: Record<string, string>, cpus: number) => number;
  playGroups: (groups: Step[][], n: number, io: { play: Play; stop: () => void; say: Say }) => Promise<{ step: Step; code: number } | null>;
  JOBS: string[]; gateSteps: (yaml: string, quick?: boolean) => Step[]; ciSteps: (yaml: string, jobs?: string[]) => Step[] }>('../../scripts/porte.mjs');
const { staleDist, SOURCES } = await load<{ staleDist: (dir: string) => string | null; SOURCES: string[] }>('../e2e/dist-a-jour.mjs');
const { isCommit } = await load<{ isCommit: (cmd: string) => boolean }>('../../.claude/hooks/crochet.mjs');
const ci = fs.readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');

/** Every entry `npm run build` reads (SOURCES), empty, in a fixture of web/. */
function writeSources(dir: string): void {
  for (const src of SOURCES) {
    if (src.includes('.')) fs.writeFileSync(`${dir}/${src}`, 'x');
    else fs.mkdirSync(`${dir}/${src}`, { recursive: true });
  }
}

describe('porte (#361)', () => {
  it('reprend les étapes de ci.yml, sans installation ni doublon, dans leur dossier', () => {
    const steps = gateSteps(ci);
    const cmds = steps.map((s) => s.cmd);
    for (const want of ['ruff check . && ruff format --check .', 'pytest -q', 'npm test', 'npm run build', 'npm run size', 'npm run e2e', 'npm run e2e:sweep']) expect(cmds).toContain(want);
    // every e2e run line of the CI job e2e is in the gate
    const e2eJob = ci.slice(ci.indexOf('\n  e2e:'), ci.indexOf('\n  e2e-webkit:'));
    for (const m of e2eJob.matchAll(/- run: (npm run e2e[\w:-]*)/g)) expect(cmds).toContain(m[1]);
    expect(cmds.some((c) => /^(pip install|npm ci|npx playwright install)/.test(c))).toBe(false);
    expect(cmds.filter((c) => c === 'npm run build')).toHaveLength(1);
    expect(steps.find((s) => s.cmd === 'npm test')?.dir).toBe('web');
    expect(steps.find((s) => s.cmd === 'pytest -q')?.dir).toBe('.');
    expect(steps.find((s) => s.cmd.startsWith('python -m collector fixtures'))?.dir).toBe('.');
    // build before the e2e
    expect(cmds.indexOf('npm run build')).toBeLessThan(cmds.indexOf('npm run e2e'));
  });

  // D95 (26/12): a job added to ci.yml and forgotten by JOBS would leave the gate green without it.
  it('joue tous les jobs de ci.yml hors WebKit, le balayage et le clavier dans le leur (D95)', () => {
    const jobs = [...ci.slice(ci.indexOf('\njobs:')).matchAll(/^ {2}([\w-]+):\s*$/gm)].map((m) => m[1]);
    expect(jobs).toHaveLength(6);
    expect(JOBS).toEqual(jobs.filter((j) => !j.startsWith('e2e-webkit')));
    const cmds = gateSteps(ci).map((s) => s.cmd);
    for (const s of ciSteps(ci, JOBS)) if (!/^(pip install|npm ci|npx playwright install)/.test(s.cmd)) expect(cmds, s.job).toContain(s.cmd);
    expect(ciSteps(ci, ['e2e-balayage']).map((s) => s.cmd)).toContain('npm run e2e:sweep');
    expect(ciSteps(ci, ['e2e']).map((s) => s.cmd)).not.toContain('npm run e2e:sweep');
  });

  it('lit une étape nommée (« - name: » puis « run: »), son dossier compris (#841)', () => {
    const yaml = 'jobs:\n  web:\n    defaults:\n      run:\n        working-directory: web\n    steps:\n      - uses: actions/checkout@v5\n        with:\n          persist-credentials: false\n      - run: npm test\n      - name: Lint\n        run: npm run lint # comment\n      - name: Fixtures\n        working-directory: .\n        run: python -m collector fixtures\n        env:\n          X: 1\n      - run: npm run build\n';
    expect(gateSteps(yaml).map((s) => [s.dir, s.cmd])).toEqual([
      ['web', 'npm test'],
      ['web', 'npm run lint'],
      ['.', 'python -m collector fixtures'],
      ['web', 'npm run build'],
    ]);
  });

  it('refuse, en la nommant, une étape dont la forme n’est pas comprise (#841)', () => {
    const job = (steps: string) => `jobs:\n  web:\n    steps:\n      - run: npm test\n${steps}`;
    // a multi-line run, a step with neither run nor uses, a run at an unexpected indentation
    expect(() => gateSteps(job('      - name: Lint\n        run: |\n          npm run lint\n'))).toThrow(/job web.*ligne 6.*run: \|/);
    expect(() => gateSteps(job('      - name: Rien\n        shell: bash\n'))).toThrow(/job web.*ligne 5.*Rien/);
    expect(() => gateSteps(job('      - name: Lint\n          run: npm run lint\n'))).toThrow(/job web.*ligne 6/);
    // 21/12 review: steps written at the indentation of « steps: » (valid YAML) emptied the job
    const flat = 'jobs:\n  collector:\n    runs-on: x\n    steps:\n    - run: pytest -q\n    - run: ruff check .\n';
    expect(() => ciSteps(flat)).toThrow(/job collector.*ligne 5.*niveau de « steps: »/);
    expect(() => ciSteps('jobs:\n  web:\n    steps:\n      - uses: a/b@v1\n')).toThrow(/job web.*aucune étape/);
    // #865 L1: a conditional run, which the gate would play whatever the condition; on a `uses`, no matter
    expect(() => gateSteps(job('      - run: npm run lint\n        if: false\n'))).toThrow(/job web.*npm run lint.*« if: »/);
    expect(() => gateSteps(job('      - name: Lint\n        continue-on-error: true\n        run: npm run lint\n'))).toThrow(/job web.*npm run lint.*continue-on-error/);
    expect(() => gateSteps(job('      - if: always()\n        uses: a/b@v1\n'))).not.toThrow();
    // a job the gate does not read is not judged
    expect(() => ciSteps('jobs:\n  autre:\n    steps:\n      - name: x\n        run: |\n          y\n')).not.toThrow();
  });

  it('la porte rapide : lint, types et tests, rien qui construit', () => {
    const cmds = gateSteps(ci, true).map((s) => s.cmd);
    expect(cmds).toEqual(expect.arrayContaining(['pytest -q', 'npm test', 'npx tsc --noEmit']));
    expect(cmds.some((c) => /build|e2e|size/.test(c))).toBe(false);
  });

  it('groupe ce qui ne partage rien : tests, puis le build et les fixtures un par un, puis tous les e2e', () => {
    const groups = gateGroups(gateSteps(ci)).map((g) => g.map((s) => s.cmd));
    expect(groups.map((g) => g.length > 1)).toEqual([true, false, false, false, true]);
    expect(groups[0]).toEqual(expect.arrayContaining(['pytest -q', 'npm test']));
    expect(groups.slice(1, 4).flat()).toEqual(['npm run build', 'npm run size', 'python -m collector fixtures -o web/dist/demo-fixtures']);
    expect(groups[4]).toEqual(expect.arrayContaining(['npm run e2e', 'npm run e2e:features', 'npm run e2e:sweep']));
    expect(groups.flat()).toEqual(gateSteps(ci).map((s) => s.cmd)); // nothing lost, same order
  });

  it('en joue autant à la fois que demandé, sinon la moitié des processeurs', () => {
    expect([atOnce({}, 4), atOnce({}, 1), atOnce({ PORTE_PARALLELE: '1' }, 8), atOnce({ PORTE_PARALLELE: '3' }, 2), atOnce({ PORTE_PARALLELE: 'x' }, 4)]).toEqual([2, 1, 1, 3, 2]);
  });

  it('chaque parcours e2e de la porte prend le port qu’on lui donne, et un seul fichier lance l’aperçu', () => {
    const read = (f: string) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    const scripts = JSON.parse(read('../package.json')).scripts as Record<string, string>;
    const files = gateGroups(gateSteps(ci)).at(-1)!.flatMap((s) => [...scripts[s.cmd.replace('npm run ', '')].matchAll(/e2e\/([\w-]+\.mjs)(?=$|\s)/g)].map((m) => m[1]));
    const run = [...new Set(files)].filter((f) => f !== 'dist-a-jour.mjs');
    expect(run.length).toBeGreaterThan(30);
    for (const f of run) {
      const src = read(`../e2e/${f}`);
      expect(src, f).toMatch(/env\.E2E_PORT/);
      // Vite refuses a second preview of the project unless told otherwise: said once, in lib.mjs
      expect(/vite\.js', 'preview'/.test(src), `${f} : passer par startPreview`).toBe(false);
    }
  });

  it('jamais deux étapes sur le même port, et la première rouge arrête tout en étant nommée', async () => {
    const step = (cmd: string): Step => ({ job: 'e2e', dir: 'web', cmd });
    const now = new Set<number>();
    const played: string[] = [];
    const said: string[] = [];
    let stopped = 0;
    let end: (() => void)[] = [];
    const io = (red: string) => ({
      play: async (s: Step, slot: number) => {
        expect(now.has(slot), s.cmd).toBe(false);
        now.add(slot);
        played.push(s.cmd);
        await (s.cmd === 'lente' ? new Promise<void>((r) => end.push(r)) : Promise.resolve());
        now.delete(slot);
        return { code: s.cmd === red ? 3 : s.cmd === 'lente' && stopped ? 1 : 0, out: '' };
      },
      stop: () => {
        stopped++;
        end.forEach((r) => r());
        end = [];
      },
      say: { start: (s: Step) => said.push(s.cmd), out: () => undefined },
    });
    const groups = [['a', 'lente', 'b', 'c'].map(step), [step('jamais')]];
    const red = await playGroups(groups, 2, io('b'));
    expect(red).toMatchObject({ step: { cmd: 'b' }, code: 3 }); // not « lente », stopped with the others
    expect(played).toEqual(['a', 'lente', 'b']);
    expect(said).toEqual(['a', 'b']);
    expect(stopped).toBe(1);
    played.length = 0;
    expect(await playGroups([['a', 'b'].map(step), [step('c')]], 2, io(''))).toBeNull();
    expect(played).toEqual(['a', 'b', 'c']);
  });

  it('les e2e refusent un dist/ absent ou plus ancien que les sources', () => {
    const dir = fs.mkdtempSync(`${tmpdir()}/porte-`);
    try {
      writeSources(dir);
      fs.writeFileSync(`${dir}/src/a.ts`, 'x');
      expect(staleDist(dir)).toMatch(/absent : lancer `npm run build`/);
      fs.mkdirSync(`${dir}/dist`, { recursive: true });
      fs.writeFileSync(`${dir}/dist/index.html`, 'x');
      const t = Date.now() / 1000;
      fs.utimesSync(`${dir}/dist/index.html`, t - 100, t - 100);
      fs.utimesSync(`${dir}/src/a.ts`, t + 5, t + 5); // clearly newer than the folders just created: no tie on the clock
      expect(staleDist(dir)).toMatch(/plus ancien que \/src\/a\.ts : lancer `npm run build`/);
      fs.utimesSync(`${dir}/dist/index.html`, t + 10, t + 10);
      expect(staleDist(dir)).toBeNull();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('les e2e refusent un dist/ construit avec une source de premier niveau supprimée depuis (#865)', () => {
    for (const gone of ['composants.html', 'tsconfig.json']) {
      const dir = fs.mkdtempSync(`${tmpdir()}/porte-`);
      try {
        writeSources(dir);
        fs.mkdirSync(`${dir}/dist`, { recursive: true });
        fs.writeFileSync(`${dir}/dist/index.html`, 'x');
        const t = Date.now() / 1000;
        fs.utimesSync(`${dir}/dist/index.html`, t + 10, t + 10);
        expect(staleDist(dir), gone).toBeNull();
        fs.rmSync(`${dir}/${gone}`, { recursive: true, force: true });
        expect(staleDist(dir), gone).toContain(`web/${gone} est absent`);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('les e2e refusent un dist/ construit avant qu’un fichier source soit supprimé (#841)', () => {
    const dir = fs.mkdtempSync(`${tmpdir()}/porte-`);
    try {
      fs.mkdirSync(`${dir}/src/views`, { recursive: true });
      fs.mkdirSync(`${dir}/dist`, { recursive: true });
      writeSources(dir);
      for (const f of ['src/a.ts', 'src/views/b.ts', 'dist/index.html']) fs.writeFileSync(`${dir}/${f}`, 'x');
      const t = Date.now() / 1000;
      for (const p of [...SOURCES, 'src/a.ts', 'src/views/b.ts', 'src/views']) fs.utimesSync(`${dir}/${p}`, t - 100, t - 100);
      fs.utimesSync(`${dir}/dist/index.html`, t - 50, t - 50);
      expect(staleDist(dir)).toBeNull();
      fs.rmSync(`${dir}/src/views/b.ts`, { recursive: true, force: true }); // deleted after the build
      expect(staleDist(dir)).toMatch(/plus ancien que \/src\/views : lancer `npm run build`/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('le crochet reconnaît un git commit, et seulement lui', () => {
    for (const c of ['git commit -m x', 'git add -A && git commit -F f', 'cd web; git commit', 'git -C /x commit --amend']) expect(isCommit(c), c).toBe(true);
    // #841: global options, a path to git, an environment set before it
    for (const c of [
      'git -c user.name=x commit -m y',
      'git -c a=b -C /x -c c=d commit',
      'git --no-pager commit -m y',
      'git --git-dir=/x/.git commit',
      '/usr/bin/git commit -m y',
      'cd web && /usr/local/bin/git -c x=1 commit',
      'env X=1 git commit -m y',
      'GIT_AUTHOR_NAME=x git commit',
      // 21/12 review: a quoted value, a long option and its value after a space, -p / -P
      'git -C "my dir" commit',
      "git -c 'user.name=A B' commit",
      'git --git-dir .git commit',
      'git --work-tree /x commit -m y',
      'git -p commit',
      'git -P commit',
    ])
      expect(isCommit(c), c).toBe(true);
    for (const c of ['git status', 'git commit-tree abc', 'echo commit', 'git log --grep commit', 'git log --grep=commit', 'git -c x=1 log --grep commit', 'echo "git commit"', '']) expect(isCommit(c), c).toBe(false);
  });
});
