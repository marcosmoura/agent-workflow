import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadConfig } from './config.ts';

const tempRepo = () => {
  const root = mkdtempSync(join(tmpdir(), 'agent-workflow-'));

  mkdirSync(join(root, '.agents'));

  return root;
};

test('loadConfig walks up from a subdirectory to the repository root', () => {
  const root = tempRepo();

  mkdirSync(join(root, '.worktrees', 'a'), { recursive: true });
  writeFileSync(join(root, '.agents', 'workflow.json'), JSON.stringify({ mainBranch: 'trunk' }));

  expect(loadConfig(join(root, '.worktrees', 'a'))).toEqual({
    root,
    config: { mainBranch: 'trunk' },
  });
});

test('loadConfig stops at a worktree, which only has the committed settings', () => {
  const root = tempRepo();
  const worktree = join(root, '.worktrees', 'a');

  writeFileSync(join(root, '.agents', 'workflow.json'), '{}');
  mkdirSync(worktree, { recursive: true });
  writeFileSync(join(worktree, '.git'), 'gitdir: ../../.git/worktrees/a\n');

  expect(loadConfig(worktree)).toBeUndefined();
});

test('loadConfig reports a file that is not a JSON object', () => {
  const root = tempRepo();

  writeFileSync(join(root, '.agents', 'workflow.json'), 'null');

  expect(loadConfig(root)).toEqual({ root, config: {}, error: 'the file must hold a JSON object' });
});

test('loadConfig stops at a nested repository and reports invalid JSON', () => {
  const outer = tempRepo();

  writeFileSync(join(outer, '.agents', 'workflow.json'), '{ broken');
  mkdirSync(join(outer, 'nested', '.git'), { recursive: true });

  expect(loadConfig(join(outer, 'nested'))).toBeUndefined();
  expect(loadConfig(outer)?.error).toBeTruthy();
});
