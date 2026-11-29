import { expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;

/** Every file under `dir`, relative to it. */
const files = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
    .sort();

// Installs from GitHub run the committed `dist/` and `antigravity/`, so they
// must match the sources.
test('dist and antigravity are built from the current sources', async () => {
  const out = mkdtempSync(join(tmpdir(), 'agent-workflow-build-'));
  const build = Bun.spawn(['bun', 'scripts/build.ts', out], { cwd: root, stderr: 'pipe' });

  expect(await build.exited).toBe(0);

  for (const dir of ['dist', 'antigravity']) {
    expect(files(join(root, dir))).toEqual(files(join(out, dir)));

    for (const file of files(join(out, dir))) {
      expect(readFileSync(join(root, dir, file), 'utf8')).toBe(
        readFileSync(join(out, dir, file), 'utf8'),
      );
    }
  }
});
