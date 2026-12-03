import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const GAMES_DIR = path.join(REPO_ROOT, 'games');
const BANNED_PACKAGES = ['phaser', 'three', 'solid-js'];
const BANNED_GLOBALS = /\b(window|document|navigator|localStorage|requestAnimationFrame|HTMLElement|HTMLCanvasElement|getComputedStyle)\b/;
const IMPORT_SPECIFIER = /(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function headlessViolations(file: string, source: string): string[] {
  const problems: string[] = [];
  const code = stripComments(source);
  for (const match of code.matchAll(IMPORT_SPECIFIER)) {
    const spec = match[1] ?? match[2] ?? '';
    if (BANNED_PACKAGES.some((name) => spec === name || spec.startsWith(`${name}/`))) {
      problems.push(`${file} imports ${spec}`);
    }
    if (
      spec.startsWith('@shared/ui') ||
      /(^|\/)(screen|controller)\/src\//.test(spec) ||
      /(^|\/)shared\/src\/ui(\/|$)/.test(spec)
    ) {
      problems.push(`${file} imports ${spec}`);
    }
  }
  const global = BANNED_GLOBALS.exec(code);
  if (global !== null) problems.push(`${file} uses ${global[1]}`);
  return problems;
}

function localImports(file: string, source: string): string[] {
  const files: string[] = [];
  for (const match of stripComments(source).matchAll(IMPORT_SPECIFIER)) {
    const spec = match[1] ?? match[2] ?? '';
    if (!spec.startsWith('.')) continue;
    const base = path.resolve(path.dirname(file), spec);
    const resolved = [base, `${base}.ts`, path.join(base, 'index.ts')].find(
      (candidate) => candidate.startsWith(GAMES_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
    );
    if (resolved !== undefined) files.push(resolved);
  }
  return files;
}

function simulationGraph(entry: string): string[] {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    queue.push(...localImports(file, fs.readFileSync(file, 'utf8')));
  }
  return [...seen];
}

test('every games/*/src/simulation.ts and its game-local imports stay headless (#83 Section 5 Rule 1)', () => {
  const entries = fs
    .readdirSync(GAMES_DIR)
    .map((id) => path.join(GAMES_DIR, id, 'src', 'simulation.ts'))
    .filter((file) => fs.existsSync(file));
  expect(entries.length).toBeGreaterThanOrEqual(5);
  const problems: string[] = [];
  for (const entry of entries) {
    for (const file of simulationGraph(entry)) {
      problems.push(...headlessViolations(path.relative(REPO_ROOT, file), fs.readFileSync(file, 'utf8')));
    }
  }
  expect(problems).toEqual([]);
});

test('the headless guard flags renderer packages, shell imports, and DOM globals', () => {
  expect(headlessViolations('x.ts', "import Phaser from 'phaser';")).toEqual(['x.ts imports phaser']);
  expect(headlessViolations('x.ts', "import { render } from 'solid-js/web';")).toEqual(['x.ts imports solid-js/web']);
  expect(headlessViolations('x.ts', "import type { ScreenSim } from '../../../screen/src/host-loop.ts';")).toEqual([
    'x.ts imports ../../../screen/src/host-loop.ts',
  ]);
  expect(headlessViolations('x.ts', "import { Button } from '../../../shared/src/ui/button.tsx';")).toEqual([
    'x.ts imports ../../../shared/src/ui/button.tsx',
  ]);
  expect(headlessViolations('x.ts', 'const w = window.innerWidth;')).toEqual(['x.ts uses window']);
  expect(headlessViolations('x.ts', "// window is fine in a comment\nimport { STEP_MS } from '@shared/platform/clock';")).toEqual([]);
});
