import { expect, test } from 'bun:test';

import { leadBrief } from './lead.ts';

const loaded = { root: '/repo', config: {} };

test('leadBrief names agents per harness', () => {
  expect(leadBrief('claude', loaded)).toContain('`agent-workflow:worker`');
  expect(leadBrief('opencode', loaded)).toContain('`worker`');
});

test('leadBrief points an unconfigured repository to the setup skill', () => {
  expect(leadBrief('opencode', undefined)).toContain('`workflow-setup`');
});

test('leadBrief gives Claude Code the configured subagent models', () => {
  const config = {
    agents: { worker: { model: 'sonnet', effort: 'medium' }, designer: { model: 'opus' } },
  };
  const brief = leadBrief('claude', { root: '/repo', config });

  expect(brief).toContain('`agent-workflow:worker`: `model: "sonnet"`, `effort: "medium"`');
  expect(brief).toContain('`designer`: `model: "opus"`');
  expect(leadBrief('opencode', { root: '/repo', config })).not.toContain('model:');
});

test('leadBrief reports invalid settings', () => {
  expect(leadBrief('claude', { ...loaded, error: 'Unexpected token' })).toContain(
    'is not valid (Unexpected token)',
  );
});
