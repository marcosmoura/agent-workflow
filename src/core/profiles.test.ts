import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { WorkflowConfig } from './config.ts';
import {
  DEFAULT_PROFILE,
  globalProfilesPath,
  mergeProfiles,
  parseOpenCodeModel,
  resolveProfile,
} from './profiles.ts';

const tempDir = (prefix: string) => mkdtempSync(join(tmpdir(), prefix));

const writeJson = (path: string, data: unknown) => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, JSON.stringify(data));
};

test('parseOpenCodeModel parses provider/model, multi-slash IDs and optional #variant', () => {
  expect(parseOpenCodeModel('anthropic/claude-sonnet-4-5')).toEqual({
    providerID: 'anthropic',
    id: 'claude-sonnet-4-5',
  });
  expect(parseOpenCodeModel('anthropic/claude-opus-4-5#high')).toEqual({
    providerID: 'anthropic',
    id: 'claude-opus-4-5',
    variant: 'high',
  });
  expect(parseOpenCodeModel('openrouter/anthropic/claude-sonnet-4-5#high')).toEqual({
    providerID: 'openrouter',
    id: 'anthropic/claude-sonnet-4-5',
    variant: 'high',
  });
  expect(parseOpenCodeModel('opencode-go/mimo-v2.6#medium')).toEqual({
    providerID: 'opencode-go',
    id: 'mimo-v2.6',
    variant: 'medium',
  });
  expect(parseOpenCodeModel('invalid')).toBeUndefined();
  expect(parseOpenCodeModel('a#b/c')).toBeUndefined();
  expect(parseOpenCodeModel('a/b#')).toBeUndefined();
  expect(parseOpenCodeModel('a/b#c#d')).toBeUndefined();
  expect(parseOpenCodeModel('')).toBeUndefined();
});

test('mergeProfiles merges repository profiles over global profiles by harness and agent', () => {
  const merged = mergeProfiles(
    {
      fast: {
        description: 'Global fast',
        claude: {
          explorer: { model: 'haiku' },
          worker: { model: 'sonnet', effort: 'low' },
        },
        antigravity: {
          worker: { model: 'flash' },
        },
      },
      globalOnly: {
        description: 'Only in global',
      },
    },
    {
      fast: {
        claude: {
          worker: { effort: 'medium' },
          reviewer: { model: 'opus' },
        },
        opencode: {
          worker: { model: 'anthropic/claude-sonnet-4-5#medium' },
        },
      },
      repoOnly: {
        description: 'Only in repo',
      },
    },
  );

  expect(merged).toEqual({
    fast: {
      description: 'Global fast',
      claude: {
        explorer: { model: 'haiku' },
        worker: { model: 'sonnet', effort: 'medium' },
        reviewer: { model: 'opus' },
      },
      opencode: {
        worker: { model: 'anthropic/claude-sonnet-4-5#medium' },
      },
      antigravity: {
        worker: { model: 'flash' },
      },
    },
    globalOnly: {
      description: 'Only in global',
    },
    repoOnly: {
      description: 'Only in repo',
    },
  });
});

test('resolveProfile defaults to base agents for Claude and empty maps for other harnesses', () => {
  const root = tempDir('agent-workflow-repo-');
  const home = tempDir('agent-workflow-home-');
  const config: WorkflowConfig = {
    agents: { worker: { model: 'sonnet', effort: 'medium' } },
  };

  expect(resolveProfile(root, config, { home })).toEqual({
    active: DEFAULT_PROFILE,
    profiles: {},
    claude: { worker: { model: 'sonnet', effort: 'medium' } },
    opencode: {},
    antigravity: {},
  });
});

test('resolveProfile applies local > repo > global precedence and resolves per-harness maps', () => {
  const root = tempDir('agent-workflow-repo-');
  const home = tempDir('agent-workflow-home-');

  writeJson(globalProfilesPath(home), {
    profile: 'cheap',
    profiles: {
      cheap: {
        claude: { worker: { model: 'haiku' } },
        opencode: { worker: { model: 'anthropic/claude-haiku-4-5' } },
        antigravity: { worker: { model: 'flash_lite' } },
      },
      thorough: {
        claude: { worker: { model: 'opus', effort: 'high' } },
        opencode: { worker: { model: 'anthropic/claude-opus-4-5#high' } },
        antigravity: { worker: { model: 'pro' } },
      },
    },
  });

  const config: WorkflowConfig = {
    profile: 'thorough',
    agents: { worker: { model: 'sonnet' } },
  };

  // Repo profile wins over global profile.
  expect(resolveProfile(root, config, { home }).active).toBe('thorough');
  expect(resolveProfile(root, config, { home }).antigravity).toEqual({
    worker: { model: 'pro' },
  });

  // Local profile wins over repo profile.
  writeJson(join(root, '.agents', 'workflow.local.json'), { profile: 'cheap' });

  const localResolved = resolveProfile(root, config, { home });

  expect(localResolved.active).toBe('cheap');
  expect(localResolved.claude).toEqual({ worker: { model: 'haiku' } });
  expect(localResolved.opencode).toEqual({ worker: { model: 'anthropic/claude-haiku-4-5' } });
  expect(localResolved.antigravity).toEqual({ worker: { model: 'flash_lite' } });

  // Local "default" explicitly resets to base settings.
  writeJson(join(root, '.agents', 'workflow.local.json'), { profile: 'default' });

  const resetResolved = resolveProfile(root, config, { home });

  expect(resetResolved.active).toBe('default');
  expect(resetResolved.claude).toEqual({ worker: { model: 'sonnet' } });
  expect(resetResolved.opencode).toEqual({});
  expect(resetResolved.antigravity).toEqual({});
});

test('resolveProfile reports unknown profile and falls back to default', () => {
  const root = tempDir('agent-workflow-repo-');
  const home = tempDir('agent-workflow-home-');
  const config: WorkflowConfig = {
    agents: { worker: { model: 'sonnet' } },
    profiles: { fast: { claude: { worker: { model: 'haiku' } } } },
  };

  writeJson(join(root, '.agents', 'workflow.local.json'), { profile: 'missing' });

  const resolved = resolveProfile(root, config, { home });

  expect(resolved.active).toBe('default');
  expect(resolved.claude).toEqual({ worker: { model: 'sonnet' } });
  expect(resolved.error).toContain('unknown profile "missing"');
  expect(resolved.error).toContain('default, fast');
});

test('resolveProfile rejects reserved "default" profile name and malformed local file', () => {
  const root = tempDir('agent-workflow-repo-');
  const home = tempDir('agent-workflow-home-');

  mkdirSync(join(root, '.agents'), { recursive: true });
  writeFileSync(join(root, '.agents', 'workflow.local.json'), '{ broken');

  const resolved = resolveProfile(
    root,
    { profiles: { default: { claude: { worker: { model: 'haiku' } } } } },
    { home },
  );

  expect(resolved.error).toContain('workflow.local.json');
  expect(resolved.error).toContain('reserved');
});

test('mergeProfiles ignores malformed non-object profile and harness entries', () => {
  const merged = mergeProfiles(
    {
      fast: {
        description: 'Global fast',
        claude: { worker: { model: 'sonnet' } },
      },
    },
    {
      fast: null as never,
      broken: { claude: 'sonnet' as never },
    },
  );

  expect(merged.fast).toEqual({
    description: 'Global fast',
    claude: { worker: { model: 'sonnet' } },
  });
  expect(merged.broken).toEqual({ claude: 'sonnet' as never });
});

test('resolveProfile falls back to default agents when a harness or agent is omitted from a profile', () => {
  const root = tempDir('agent-workflow-repo-');
  const home = tempDir('agent-workflow-home-');
  const config: WorkflowConfig = {
    agents: {
      explorer: { model: 'haiku' },
      worker: { model: 'sonnet', effort: 'medium' },
      reviewer: { model: 'opus', effort: 'high' },
    },
    profiles: {
      'opencode-only': {
        opencode: {
          reviewer: { model: 'google/gemini-4-neon#high' },
        },
      },
      'partial-claude': {
        claude: {
          worker: { model: 'haiku' },
        },
      },
    },
  };

  // Omitting `claude` entirely keeps every default from `config.agents`.
  writeJson(join(root, '.agents', 'workflow.local.json'), { profile: 'opencode-only' });

  const opencodeOnly = resolveProfile(root, config, { home });

  expect(opencodeOnly.claude).toEqual(config.agents!);
  expect(opencodeOnly.opencode).toEqual({ reviewer: { model: 'google/gemini-4-neon#high' } });

  // Overriding one agent in `claude` keeps defaults for all other agents and replaces the overridden one.
  writeJson(join(root, '.agents', 'workflow.local.json'), { profile: 'partial-claude' });

  const partialClaude = resolveProfile(root, config, { home });

  expect(partialClaude.claude).toEqual({
    explorer: { model: 'haiku' },
    worker: { model: 'haiku' },
    reviewer: { model: 'opus', effort: 'high' },
  });
});
