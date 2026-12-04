import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isGameControlPrefix } from '../net/game-control.ts';
import { createInputBuffer } from '../input/input-buffer.ts';
import { CONTROLLER_REV } from '../net/sdp/qr-target.ts';
import { PLAYER_COLORS } from '../../ui/player-colors.ts';
import type { GameManifest } from './manifest.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const SHARED_SRC = path.join(REPO_ROOT, 'shared/src');
const GAMES_DIR = path.join(REPO_ROOT, 'games');
const IMPORT_SPEC = /(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function walkFiles(dir: string, exts: readonly string[]): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out.sort();
}

function walkDirs(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    out.push(full, ...walkDirs(full));
  }
  return out.sort();
}

function hasDirectTsFiles(dir: string): boolean {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .some((e) => e.isFile() && /\.(ts|tsx)$/.test(e.name) && !e.name.includes('.test.'));
}

describe('architecture invariants', () => {
  it('enforces shared/src feature barrels, re-export-only barrels, package.json exports, and explicit .ts/.tsx internal imports', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'shared/package.json'), 'utf8')) as {
      exports: Record<string, string | { browser?: string }>;
    };
    const exportTargets = new Set(
      Object.values(pkg.exports).map((v) =>
        path.resolve(REPO_ROOT, 'shared', typeof v === 'string' ? v : (v.browser ?? '')),
      ),
    );

    const featureDirs = walkDirs(SHARED_SRC).filter((d) => hasDirectTsFiles(d));
    const missingBarrels: string[] = [];
    const nonPureBarrels: string[] = [];
    const unexportedBarrels: string[] = [];

    for (const dir of featureDirs) {
      const tsBarrel = path.join(dir, 'index.ts');
      const tsxBarrel = path.join(dir, 'index.tsx');
      const barrel = fs.existsSync(tsBarrel) ? tsBarrel : fs.existsSync(tsxBarrel) ? tsxBarrel : null;
      if (barrel === null) {
        missingBarrels.push(path.relative(REPO_ROOT, dir));
        continue;
      }
      if (!exportTargets.has(barrel)) {
        unexportedBarrels.push(path.relative(REPO_ROOT, barrel));
      }
      const code = stripComments(fs.readFileSync(barrel, 'utf8')).trim();
      if (/\b(function|class|const|let|var)\b/.test(code)) {
        nonPureBarrels.push(path.relative(REPO_ROOT, barrel));
      }
    }

    expect(missingBarrels).toEqual([]);
    expect(unexportedBarrels).toEqual([]);
    expect(nonPureBarrels).toEqual([]);

    const badSharedImports: string[] = [];
    for (const file of walkFiles(SHARED_SRC, ['.ts', '.tsx'])) {
      if (file.includes('.test.')) continue;
      const code = stripComments(fs.readFileSync(file, 'utf8'));
      for (const match of code.matchAll(IMPORT_SPEC)) {
        const spec = match[1] ?? match[2] ?? '';
        if (spec === '@shared' || spec.startsWith('@shared/')) {
          badSharedImports.push(`${path.relative(REPO_ROOT, file)} imports ${spec}`);
        } else if (spec.startsWith('.') && !/\.(ts|tsx|css)$/.test(spec)) {
          badSharedImports.push(`${path.relative(REPO_ROOT, file)} missing extension on ${spec}`);
        }
      }
    }
    expect(badSharedImports).toEqual([]);
  });

  it('enforces @shared/* path aliases, tsconfig inheritance, and Vite tsconfigPaths', () => {
    const deepRelative: string[] = [];
    for (const root of ['screen/src', 'controller/src', 'games']) {
      for (const file of walkFiles(path.join(REPO_ROOT, root), ['.ts', '.tsx'])) {
        const code = stripComments(fs.readFileSync(file, 'utf8'));
        for (const match of code.matchAll(IMPORT_SPEC)) {
          const spec = match[1] ?? match[2] ?? '';
          if (spec.includes('shared/src/') && !spec.includes('?raw')) {
            deepRelative.push(`${path.relative(REPO_ROOT, file)} -> ${spec}`);
          }
        }
      }
    }
    expect(deepRelative).toEqual([]);

    const gameDirs = fs
      .readdirSync(GAMES_DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => path.join('games', e.name));

    for (const pkgDir of ['screen', 'controller', 'server', 'shared', ...gameDirs]) {
      const tsconfigPath = path.join(REPO_ROOT, pkgDir, 'tsconfig.json');
      if (!fs.existsSync(tsconfigPath)) continue;
      const cfg = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8')) as {
        compilerOptions?: { paths?: unknown };
      };
      expect(cfg.compilerOptions?.paths, `${pkgDir}/tsconfig.json must not override paths`).toBeUndefined();
    }

    for (const pkgDir of ['screen', 'controller', ...gameDirs]) {
      for (const name of ['vite.config.ts', 'vitest.config.ts']) {
        const cfgPath = path.join(REPO_ROOT, pkgDir, name);
        if (fs.existsSync(cfgPath)) {
          const src = fs.readFileSync(cfgPath, 'utf8');
          expect(src, `${pkgDir}/${name} must enable tsconfigPaths: true`).toMatch(/tsconfigPaths\s*:\s*true/);
        }
      }
    }
  });

  it('enforces server/src Node strip-types import rules and zero-sim isolation', () => {
    const violations: string[] = [];
    for (const file of walkFiles(path.join(REPO_ROOT, 'server/src'), ['.ts'])) {
      if (file.endsWith('.test.ts')) continue;
      const code = stripComments(fs.readFileSync(file, 'utf8'));
      for (const line of code.split('\n')) {
        if (/^\s*import\s+(?!type\b).*from\s+['"]@shared/.test(line)) {
          violations.push(`${path.relative(REPO_ROOT, file)}: runtime @shared import: ${line.trim()}`);
        }
      }
      for (const match of code.matchAll(IMPORT_SPEC)) {
        const spec = match[1] ?? match[2] ?? '';
        if (
          spec === 'phaser' ||
          spec === 'three' ||
          spec === 'solid-js' ||
          spec.includes('/games/') ||
          spec.startsWith('@games/')
        ) {
          violations.push(`${path.relative(REPO_ROOT, file)} imports ${spec}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('enforces platform-to-game isolation and lazy runtime loading', () => {
    const allowedGameImporters = new Set([
      path.join(REPO_ROOT, 'screen/src/register-games.ts'),
      path.join(REPO_ROOT, 'controller/src/register-games.ts'),
    ]);
    const leaks: string[] = [];
    for (const root of ['screen/src', 'controller/src', 'server/src']) {
      for (const file of walkFiles(path.join(REPO_ROOT, root), ['.ts', '.tsx'])) {
        if (file.includes('.test.') || allowedGameImporters.has(file)) continue;
        const code = stripComments(fs.readFileSync(file, 'utf8'));
        for (const match of code.matchAll(IMPORT_SPEC)) {
          const spec = match[1] ?? match[2] ?? '';
          if (spec.includes('/games/') || spec.startsWith('@games/')) {
            leaks.push(`${path.relative(REPO_ROOT, file)} imports ${spec}`);
          }
        }
      }
    }
    expect(leaks).toEqual([]);

    const gameIds = fs
      .readdirSync(GAMES_DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);

    for (const shellFile of [
      'screen/src/app.tsx',
      'screen/src/components/holistic/holistic-match-shell.tsx',
    ]) {
      const src = stripComments(fs.readFileSync(path.join(REPO_ROOT, shellFile), 'utf8'));
      for (const id of gameIds) {
        expect(src, `${shellFile} must not hardcode game id ${id}`).not.toContain(`'${id}'`);
        expect(src, `${shellFile} must not hardcode game id ${id}`).not.toContain(`"${id}"`);
      }
    }
  });

  it('enforces game registry parity, valid GameManifest/viewConfig, and ALLOWED_GAME_PREFIXES coverage', async () => {
    const gameIds = fs
      .readdirSync(GAMES_DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();

    const screenReg = fs.readFileSync(path.join(REPO_ROOT, 'screen/src/register-games.ts'), 'utf8');
    const ctrlReg = fs.readFileSync(path.join(REPO_ROOT, 'controller/src/register-games.ts'), 'utf8');

    for (const id of gameIds) {
      const manifestPath = path.join(GAMES_DIR, id, 'src/manifest.ts');
      const simPath = path.join(GAMES_DIR, id, 'src/simulation.ts');
      const runtimePath = path.join(GAMES_DIR, id, 'src/screen-runtime.ts');
      const ctrlPath = path.join(GAMES_DIR, id, 'src/controller-view.tsx');
      expect(fs.existsSync(manifestPath)).toBe(true);
      expect(fs.existsSync(simPath)).toBe(true);
      expect(fs.existsSync(runtimePath)).toBe(true);
      expect(fs.existsSync(ctrlPath)).toBe(true);

      expect(screenReg, `screen/src/register-games.ts missing ${id}`).toContain(`games/${id}/src/`);
      expect(ctrlReg, `controller/src/register-games.ts missing ${id}`).toContain(`games/${id}/src/`);

      const mod = (await import(manifestPath)) as Record<string, unknown>;
      const manifest = Object.values(mod).find(
        (v): v is GameManifest => typeof v === 'object' && v !== null && 'id' in v && 'viewConfig' in v,
      );
      expect(manifest, `${id} must export a GameManifest`).toBeDefined();
      expect(manifest!.id).toBe(id);
      expect(manifest!.minPlayers).toBeGreaterThanOrEqual(1);
      expect(manifest!.maxPlayers).toBeLessThanOrEqual(8);
      expect(manifest!.minPlayers).toBeLessThanOrEqual(manifest!.maxPlayers);

      if (manifest!.viewConfig.mode === 'team-exclusive') {
        expect(manifest!.viewConfig.requiredTeams).toBeGreaterThanOrEqual(2);
        expect(typeof manifest!.viewConfig.allowHolisticSpectator).toBe('boolean');
      } else {
        expect(manifest!.viewConfig.mode).toBe('holistic');
      }

      const runtimeSrc = fs.readFileSync(runtimePath, 'utf8');
      const rematchMatch = /rematchEventType:\s*['"]([a-z]+):[a-z-]+['"]/.exec(runtimeSrc);
      if (rematchMatch !== null) {
        expect(isGameControlPrefix(rematchMatch[1]!), `${id} rematch prefix ${rematchMatch[1]} missing from ALLOWED_GAME_PREFIXES`).toBe(true);
      }

      const ctrlSrc = stripComments(fs.readFileSync(ctrlPath, 'utf8'));
      expect(ctrlSrc, `${id} controller-view must not run requestAnimationFrame loops`).not.toMatch(
        /\brequestAnimationFrame\b/,
      );
    }
  });

  it('enforces Industrial Neo-Brutalism CSS ban list, player color sync, CONTROLLER_REV semver, and no tracked secrets', () => {
    const bannedPatterns = [
      /backdrop-filter\s*:/,
      /-webkit-backdrop-filter\s*:/,
      /\bbackdrop-blur\b/,
      /\bshadow-(?:lg|xl|2xl)\b/,
      /\bbg-slate-900\b/,
    ];
    const cssViolations: string[] = [];
    for (const root of ['shared/src/ui', 'screen/src', 'controller/src', 'games']) {
      for (const file of walkFiles(path.join(REPO_ROOT, root), ['.css', '.ts', '.tsx'])) {
        if (file.includes('.test.')) continue;
        const src = fs.readFileSync(file, 'utf8');
        for (const pattern of bannedPatterns) {
          if (pattern.test(src)) {
            cssViolations.push(`${path.relative(REPO_ROOT, file)} matches ${pattern}`);
          }
        }
      }
    }
    expect(cssViolations).toEqual([]);

    expect(PLAYER_COLORS).toHaveLength(8);
    expect(new Set(PLAYER_COLORS).size).toBe(8);
    const themeCss = fs.readFileSync(path.join(SHARED_SRC, 'ui/theme.css'), 'utf8');
    PLAYER_COLORS.forEach((hex, idx) => {
      const slot = idx + 1;
      expect(themeCss).toMatch(new RegExp(`--player-${slot}:\\s*${hex}`, 'i'));
      expect(themeCss).toMatch(new RegExp(`--player-${slot}-ink:`));
    });

    expect(CONTROLLER_REV).toMatch(/^\d+\.\d+\.\d+$/);

    const tracked = execSync('git ls-files', { cwd: REPO_ROOT, encoding: 'utf8' }).split('\n');
    const secretFiles = tracked.filter(
      (f) =>
        /(^|\/)\.env(\.|$)/.test(f) ||
        f === '.cursor/mcp.json' ||
        /\.(pem|key)$/.test(f),
    );
    expect(secretFiles).toEqual([]);
  });

  it('enforces pruned agent-text boundaries and zero broken relative markdown links', () => {
    for (const prunedDir of ['.agents', '.cursor', 'plans', 'specifications']) {
      expect(fs.existsSync(path.join(REPO_ROOT, prunedDir)), `${prunedDir} must remain pruned`).toBe(false);
    }

    const mdFiles = ['AGENTS.md', 'README.md', 'docs/games.md'];
    const brokenLinks: string[] = [];
    const linkRe = /\[[^\]]+\]\(([^)]+)\)/g;
    for (const rel of mdFiles) {
      const abs = path.join(REPO_ROOT, rel);
      expect(fs.existsSync(abs), `${rel} must exist`).toBe(true);
      const src = fs.readFileSync(abs, 'utf8');
      for (const match of src.matchAll(linkRe)) {
        const target = match[1]!;
        if (/^(https?:|mailto:|#)/.test(target)) continue;
        const targetPath = target.split('#')[0]!;
        if (targetPath === '') continue;
        const resolved = path.resolve(path.dirname(abs), targetPath);
        if (!fs.existsSync(resolved)) {
          brokenLinks.push(`${rel} -> ${target}`);
        }
      }
    }
    expect(brokenLinks).toEqual([]);
  });

  it('enforces Number.isInteger slot guards on rehydrateEvents and InputBuffer, and forbids side-channel padState controller props', async () => {
    const gameIds = fs
      .readdirSync(GAMES_DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();

    const invalidSlots = [Number.NaN, 1.5, -1, 8];
    for (const id of gameIds) {
      const eventsPath = path.join(GAMES_DIR, id, 'src/events.ts');
      if (fs.existsSync(eventsPath)) {
        const eventsMod = (await import(eventsPath)) as Record<string, unknown>;
        for (const [fnName, fn] of Object.entries(eventsMod)) {
          if (typeof fn === 'function' && /rehydrate.*events/i.test(fnName)) {
            const emptyState = new Float32Array(256);
            for (const badSlot of invalidSlots) {
              expect(
                (fn as (state: Float32Array, slot: number) => unknown[])(emptyState, badSlot),
                `${id} ${fnName} must return [] for invalid slot ${badSlot}`,
              ).toEqual([]);
            }
          }
        }
      }

      const ctrlPath = path.join(GAMES_DIR, id, 'src/controller-view.tsx');
      const ctrlSrc = stripComments(fs.readFileSync(ctrlPath, 'utf8'));
      if (/\bprops\.padState\b|\bpadState\s*\??:/.test(ctrlSrc)) {
        expect(ctrlSrc, `${id} controller-view.tsx declares padState prop without forwarding it to ControllerShell`).toMatch(
          /padState=\{props\.padState\}/,
        );
      }
    }

    const buf = createInputBuffer();
    for (const badSlot of invalidSlots) {
      expect(buf.accept(badSlot, 1, 0, 0, 0, 1000)).toBe(false);
      expect(() => buf.clearSeq(badSlot)).not.toThrow();
    }
  });
});
