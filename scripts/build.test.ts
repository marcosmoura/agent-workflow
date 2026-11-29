import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;

// Installs from GitHub run the committed `dist/`, so it must match the sources.
test('dist is built from the current sources', async () => {
  const outdir = mkdtempSync(join(tmpdir(), 'agent-workflow-dist-'));
  const build = Bun.spawn(['bun', 'scripts/build.ts', outdir], { cwd: root, stderr: 'pipe' });

  expect(await build.exited).toBe(0);

  for (const file of ['opencode.js', 'claude-hook.js']) {
    expect(readFileSync(join(root, 'dist', file), 'utf8')).toBe(
      readFileSync(join(outdir, file), 'utf8'),
    );
  }
});
