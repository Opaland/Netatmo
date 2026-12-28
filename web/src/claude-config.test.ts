// The agents and skills of Claude Code kept in the repository (.claude/): each one is loadable (name
// and description, the name of its file) and every path or command it sends the reader to exists.
// An instruction that points nowhere is followed wrong, in silence.
import { describe, expect, it } from 'vitest';

const fsName = 'node:fs';
const { readFileSync, readdirSync, existsSync } = (await import(/* @vite-ignore */ fsName)) as {
  readFileSync: (u: URL, enc: 'utf8') => string;
  readdirSync: (u: URL) => string[];
  existsSync: (u: URL) => boolean;
};

const ROOT = new URL('../../', import.meta.url);
const at = (path: string) => new URL(path, ROOT);
const read = (path: string) => readFileSync(at(path), 'utf8');

const agents = readdirSync(at('.claude/agents/')).map((f) => ({ name: f.replace(/\.md$/, ''), path: `.claude/agents/${f}` }));
const skills = readdirSync(at('.claude/skills/')).map((d) => ({ name: d, path: `.claude/skills/${d}/SKILL.md` }));
const scripts = Object.keys((JSON.parse(read('web/package.json')) as { scripts: Record<string, string> }).scripts);

/** The paths quoted in backticks: a folder of the repository first, a file name with its extension last. */
const paths = (text: string) => [...text.matchAll(/`((?:\.claude|\.github|collector|docs|scripts|tests|web)\/[^`\s*…]*\.\w+)`/g)].map((m) => m[1]);

describe('agents et skills de Claude Code', () => {
  it('il y en a (sinon le test ne prouve rien)', () => {
    expect(agents.length).toBeGreaterThanOrEqual(3);
    expect(skills.length).toBeGreaterThanOrEqual(3);
  });

  it.each([...agents, ...skills])('$path : se charge et ne renvoie qu’à ce qui existe', ({ name, path }) => {
    const text = read(path);
    const head = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
    expect(head).toMatch(new RegExp(`^name: ${name}$`, 'm'));
    expect(head).toMatch(/^description: .{40,}/m);
    const quoted = paths(text);
    expect(quoted.length).toBeGreaterThan(0);
    expect(quoted.filter((p) => !existsSync(at(p)))).toEqual([]);
    const run = [...text.matchAll(/npm run ([\w:-]+)/g)].map((m) => m[1]);
    expect(run.filter((s) => !scripts.includes(s))).toEqual([]);
  });

  it('les agents de revue ne modifient rien : ils n’ont pas les outils d’écriture', () => {
    for (const { path } of agents) {
      const tools = /^tools: (.*)$/m.exec(read(path))?.[1] ?? '';
      expect(tools, path).not.toBe('');
      if (!path.endsWith('verificateur-de-tests.md')) expect(tools).not.toMatch(/\b(Edit|Write|NotebookEdit)\b/);
    }
  });

  it('CLAUDE.md les annonce', () => {
    const guide = read('CLAUDE.md');
    for (const { name } of [...agents, ...skills]) expect(guide).toContain(`\`${name}\``);
  });
});
