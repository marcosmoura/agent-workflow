import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;

test('build script generates dist and antigravity artifacts for every agent and skill', async () => {
  const out = mkdtempSync(join(tmpdir(), 'agent-workflow-build-'));
  const build = Bun.spawn(['bun', 'scripts/build.ts', out], { cwd: root, stderr: 'pipe' });

  expect(await build.exited).toBe(0);

  expect(existsSync(join(out, 'dist', 'opencode.js'))).toBe(true);
  expect(existsSync(join(out, 'dist', 'claude-hook.js'))).toBe(true);
  expect(existsSync(join(out, 'antigravity', 'plugin.json'))).toBe(true);
  expect(existsSync(join(out, 'antigravity', 'hooks.json'))).toBe(true);
  expect(existsSync(join(out, 'antigravity', 'scripts', 'hook.js'))).toBe(true);

  for (const file of readdirSync(join(root, 'agents')).filter((name) => name.endsWith('.md'))) {
    expect(existsSync(join(out, 'antigravity', 'agents', file))).toBe(true);
  }

  for (const entry of readdirSync(join(root, 'skills'), { withFileTypes: true })) {
    if (entry.isDirectory()) {
      expect(existsSync(join(out, 'antigravity', 'skills', entry.name, 'SKILL.md'))).toBe(true);
    }
  }
});
