import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

describe('server Node.js strip-types entrypoints', () => {
  it('imports index.ts and dev-frontends.ts under --experimental-strip-types without side effects', () => {
    const indexUrl = pathToFileURL(path.resolve(import.meta.dirname, 'index.ts')).href;
    const devFrontendsUrl = pathToFileURL(path.resolve(import.meta.dirname, 'dev-frontends.ts')).href;
    const script = [
      `const indexMod = await import(${JSON.stringify(indexUrl)});`,
      `const devMod = await import(${JSON.stringify(devFrontendsUrl)});`,
      'if (typeof indexMod.start !== "function" || typeof indexMod.startRelay !== "function") process.exit(2);',
      'if (typeof devMod.mountDevFrontends !== "function") process.exit(3);',
      'process.stdout.write("ok");',
    ].join('\n');

    const result = spawnSync(
      process.execPath,
      ['--experimental-strip-types', '--input-type=module', '-e', script],
      { encoding: 'utf8', timeout: 10_000 },
    );

    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe('ok');
  });
});
