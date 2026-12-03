import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import type { WorkflowConfig } from './config.ts';
import { guardWorkerCommand, isWorker } from './guard.ts';

const config: WorkflowConfig = {
  checks: {
    gate: 'bun run check',
    package: 'bunx turbo run test --filter={package}',
    conditional: [{ when: 'web changed', command: 'bun run test:e2e' }],
  },
  guard: {
    deny: [{ pattern: '\\bturbo run\\b(?![^;&|]*--filter)[^;&|]*\\btest\\b', reason: 'filter it' }],
  },
};

const template = JSON.parse(
  readFileSync(new URL('../../templates/workflow.json', import.meta.url), 'utf8'),
) as WorkflowConfig;

describe('guardWorkerCommand', () => {
  test("lets the template's package check run and refuses its gate", () => {
    expect(guardWorkerCommand('npm run check --workspace=web', false, template)).toBeUndefined();
    expect(guardWorkerCommand('npm run check', false, template)).toContain('gate');
  });

  test('refuses the gate chained after a package check', () => {
    for (const command of [
      'npm run check --workspace=web && npm run check',
      'npm run check --workspace=web; npm run check 2>&1',
      'npm run check && npm run check --workspace=web',
    ]) {
      expect(guardWorkerCommand(command, false, template)).toContain('gate');
    }

    expect(
      guardWorkerCommand(
        'npm run check --workspace=web && npm run check --workspace=api',
        false,
        template,
      ),
    ).toBeUndefined();
  });

  test('refuses every command of a gate list and lets area checks run', () => {
    const areas: WorkflowConfig = {
      checks: {
        gate: ['bun run lint', 'bun run format:check', 'bun run test'],
        package: { ui: ['bun run lint:ui', 'bun run test:ui'], native: 'bun run test:native' },
      },
    };

    expect(guardWorkerCommand('bun run lint', false, areas)).toContain('ui: `bun run lint:ui`');
    expect(guardWorkerCommand('bun run test', false, areas)).toContain('gate');
    expect(guardWorkerCommand('bun run lint:ui', false, areas)).toBeUndefined();
    expect(guardWorkerCommand('bun run test:native', false, areas)).toBeUndefined();
  });

  test('sees the gate behind environment variables and wrappers', () => {
    for (const command of [
      'CI=1 bun run check',
      'timeout 600 bun run check',
      'timeout -k 5 600 bun run check',
      'nice -n 19 bun run check',
      'nice -10 bun run check',
      'nohup bun run check',
      'time -p bun run check',
      'env bun run check',
    ]) {
      expect(guardWorkerCommand(command, false, config)).toContain('gate');
    }
  });

  test('allows read-only git commands and quoted text', () => {
    for (const command of [
      'git merge-base main HEAD',
      'git diff $(git merge-base main HEAD)',
      'git stash list',
      'git worktree list',
      "rg 'foo|git push' docs",
    ]) {
      expect(guardWorkerCommand(command, false, config)).toBeUndefined();
    }
  });

  test('refuses staging and pulling', () => {
    expect(guardWorkerCommand('git add -A', false, config)).toContain('stage');
    expect(guardWorkerCommand('git pull', false, config)).toContain('stage');
  });

  test('ignores malformed settings instead of throwing or refusing everything', () => {
    const malformed = {
      checks: { gate: 42, conditional: [{ when: 'x' }, null] },
      guard: { deny: [{ reason: 'no pattern' }, { pattern: '', reason: 'empty' }] },
    } as unknown as WorkflowConfig;

    expect(guardWorkerCommand('bun test src/a.test.ts', false, malformed)).toBeUndefined();
  });

  test('allows focused commands', () => {
    expect(
      guardWorkerCommand('bunx turbo run test --filter=@x/web', false, config),
    ).toBeUndefined();
    expect(guardWorkerCommand('git diff --stat', false, config)).toBeUndefined();
    expect(guardWorkerCommand('echo sleepy', false, config)).toBeUndefined();
  });

  test('refuses background runs and polling', () => {
    expect(guardWorkerCommand('bun test', true, config)).toContain('background');
    expect(guardWorkerCommand('sleep 30', false, config)).toContain('sleep');
    expect(guardWorkerCommand('while true; do sleep 5; done', false, config)).toContain('sleep');
  });

  test('refuses polling on any line or in a group', () => {
    expect(guardWorkerCommand('npm test\nsleep 30', false, config)).toContain('sleep');
    expect(guardWorkerCommand('  sleep 30', false, config)).toContain('sleep');
    expect(guardWorkerCommand('{ sleep 5; }', false, config)).toContain('sleep');
  });

  test('refuses git writes', () => {
    for (const command of [
      'git commit -m x',
      'cd a && git push',
      'git -C . commit -m x',
      'git stash',
      'git clean -fd',
      'git restore .',
      'git reset',
      'git branch -D x',
    ]) {
      expect(guardWorkerCommand(command, false, config)).toContain('commit');
    }

    expect(guardWorkerCommand('git log --oneline -5', false, config)).toBeUndefined();
    expect(guardWorkerCommand('git diff HEAD -- src', false, config)).toBeUndefined();
  });

  test('refuses the gate as a whole command and names the package check', () => {
    expect(guardWorkerCommand('bun run check', false, config)).toContain('--filter={package}');
    expect(guardWorkerCommand('bun  run check 2>&1', false, config)).toContain('gate');
    expect(guardWorkerCommand('cd x && bun run check', false, config)).toContain('gate');
    expect(guardWorkerCommand('bun run check:types', false, config)).toBeUndefined();
  });

  test('refuses the conditional checks', () => {
    expect(guardWorkerCommand('bun run test:e2e', false, config)).toContain('conditional');
    expect(guardWorkerCommand('bun run test:e2e:ui', false, config)).toBeUndefined();
  });

  test('applies repository rules', () => {
    expect(guardWorkerCommand('bunx turbo run lint test', false, config)).toBe('filter it');
  });

  test('ignores invalid patterns', () => {
    const invalid: WorkflowConfig = { guard: { deny: [{ pattern: '(', reason: 'r' }] } };

    expect(guardWorkerCommand('x', false, invalid)).toBeUndefined();
  });
});

test('isWorker matches only the plugin worker', () => {
  expect(isWorker('worker')).toBe(true);
  expect(isWorker('agent-workflow:worker')).toBe(true);
  expect(isWorker('reviewer')).toBe(false);
  expect(isWorker('other-plugin:worker')).toBe(false);
  expect(isWorker(undefined)).toBe(false);
});
