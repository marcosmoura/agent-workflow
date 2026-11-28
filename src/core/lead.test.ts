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

test('leadBrief reports invalid settings', () => {
  expect(leadBrief('claude', { ...loaded, error: 'Unexpected token' })).toContain(
    'is not valid (Unexpected token)',
  );
});
