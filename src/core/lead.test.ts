import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { leadBrief } from './lead.ts';

const emptyHome = () => mkdtempSync(join(tmpdir(), 'agent-workflow-home-'));
const loaded = { root: '/repo', config: {} };

test('leadBrief names agents per harness', () => {
  const home = emptyHome();

  expect(leadBrief('claude', loaded, { home })).toContain('`agent-workflow:worker`');
  expect(leadBrief('opencode', loaded, { home })).toContain('`worker`');
  expect(leadBrief('antigravity', loaded, { home })).toContain('`worker`');
  expect(leadBrief('antigravity', loaded, { home })).not.toContain('agent-workflow:');
});

test('leadBrief tells the Antigravity lead how to start subagents', () => {
  const home = emptyHome();

  expect(leadBrief('antigravity', loaded, { home })).toContain('`invoke_subagent`');
  expect(leadBrief('opencode', loaded, { home })).not.toContain('invoke_subagent');
});

test('leadBrief points an unconfigured repository to the setup skill', () => {
  expect(leadBrief('opencode', undefined, { home: emptyHome() })).toContain('`workflow-setup`');
});

test('leadBrief gives Claude Code the configured subagent models', () => {
  const home = emptyHome();
  const config = {
    agents: { worker: { model: 'sonnet', effort: 'medium' }, designer: { model: 'opus' } },
  };
  const brief = leadBrief('claude', { root: '/repo', config }, { home });

  expect(brief).toContain('`agent-workflow:worker`: `model: "sonnet"`, `effort: "medium"`');
  expect(brief).toContain('`designer`: `model: "opus"`');
  expect(leadBrief('opencode', { root: '/repo', config }, { home })).not.toContain('model:');
});

test('leadBrief applies active model profiles for Claude Code and Antigravity', () => {
  const home = emptyHome();
  const config = {
    profile: 'fast',
    profiles: {
      fast: {
        claude: { worker: { model: 'haiku', effort: 'low' } },
        antigravity: {
          explorer: { model: 'flash_lite' as const },
          worker: { model: 'flash' as const },
          reviewer: { model: 'pro' as const },
        },
        opencode: { worker: { model: 'anthropic/claude-haiku-4-5' } },
      },
    },
  };

  const claudeBrief = leadBrief('claude', { root: '/repo', config }, { home });

  expect(claudeBrief).toContain('Active model profile: `fast`');
  expect(claudeBrief).toContain('`agent-workflow:profile`');
  expect(claudeBrief).toContain('(`/agent-workflow:profile`)');
  expect(claudeBrief).toContain('`agent-workflow:worker`: `model: "haiku"`, `effort: "low"`');

  const agyBrief = leadBrief('antigravity', { root: '/repo', config }, { home });

  expect(agyBrief).toContain('Active model profile: `fast`');
  expect(agyBrief).toContain('`profile`');
  expect(agyBrief).toContain('`explorer`: `Model: "flash_lite"`');
  expect(agyBrief).toContain('`worker`: `Model: "flash"`');
  expect(agyBrief).toContain('`reviewer`: `Model: "pro"`');

  const ocBrief = leadBrief('opencode', { root: '/repo', config }, { home });

  expect(ocBrief).toContain('Active model profile: `fast`');
  expect(ocBrief).not.toContain('Model: "');
});

test('leadBrief omits worker when workers.enabled is false', () => {
  const home = emptyHome();
  const config = {
    workers: { enabled: false },
    agents: {
      worker: { model: 'sonnet', effort: 'medium' },
      reviewer: { model: 'opus', effort: 'medium' },
    },
    profile: 'fast',
    profiles: {
      fast: {
        claude: {
          worker: { model: 'haiku', effort: 'low' },
          reviewer: { model: 'sonnet', effort: 'medium' },
        },
        antigravity: {
          worker: { model: 'flash' as const },
          reviewer: { model: 'pro' as const },
        },
      },
    },
  };

  const claudeBrief = leadBrief('claude', { root: '/repo', config }, { home });

  expect(claudeBrief).toContain(
    'Subagents: `agent-workflow:spec-reviewer`, `agent-workflow:reviewer` and `agent-workflow:explorer`.',
  );
  expect(claudeBrief).not.toContain('agent-workflow:worker');
  expect(claudeBrief).toContain('`agent-workflow:reviewer`: `model: "sonnet"`, `effort: "medium"`');

  const agyBrief = leadBrief('antigravity', { root: '/repo', config }, { home });

  expect(agyBrief).toContain('Subagents: `spec-reviewer`, `reviewer` and `explorer`.');
  expect(agyBrief).not.toContain('`worker`');
  expect(agyBrief).toContain('`reviewer`: `Model: "pro"`');

  const ocBrief = leadBrief('opencode', { root: '/repo', config }, { home });

  expect(ocBrief).toContain('Subagents: `spec-reviewer`, `reviewer` and `explorer`.');
  expect(ocBrief).not.toContain('`worker`');
});

test('leadBrief reports invalid settings and profile warnings', () => {
  const home = emptyHome();

  expect(leadBrief('claude', { ...loaded, error: 'Unexpected token' }, { home })).toContain(
    'is not valid (Unexpected token)',
  );
  expect(leadBrief('claude', { root: '/repo', config: { profile: 'nope' } }, { home })).toContain(
    'Model profile warning:',
  );
});
