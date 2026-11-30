import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseFrontmatter } from '../core/frontmatter.ts';

import plugin from './index.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));

// The plugin registers every file in `agents/` and `skills/` by its name.
test('every agent and skill has a matching name and a description', () => {
  for (const file of readdirSync(`${root}agents`)) {
    const { data } = parseFrontmatter(readFileSync(`${root}agents/${file}`, 'utf8'));

    expect(data.name).toBe(file.replace(/\.md$/, ''));
    expect(data.description).toBeTruthy();
  }

  for (const dir of readdirSync(`${root}skills`)) {
    const { data } = parseFrontmatter(readFileSync(`${root}skills/${dir}/SKILL.md`, 'utf8'));

    expect(data.name).toBe(dir);
    expect(data.description).toBeTruthy();
  }
});

test('opencode plugin applies active profile models and reloads on local profile switch', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-workflow-oc-'));
  const fakeHome = mkdtempSync(join(tmpdir(), 'agent-workflow-home-'));
  const prevHome = process.env.HOME;

  process.env.HOME = fakeHome;

  try {
    mkdirSync(join(dir, '.git'));
    mkdirSync(join(dir, '.agents'));
    writeFileSync(
      join(dir, '.agents', 'workflow.json'),
      JSON.stringify({
        profile: 'fast',
        profiles: {
          fast: {
            opencode: {
              worker: { model: 'anthropic/claude-sonnet-4-5#low' },
              reviewer: { model: 'openrouter/anthropic/claude-opus-4-5#medium' },
            },
          },
          thorough: {
            opencode: {
              worker: { model: 'anthropic/claude-opus-4-5#high' },
            },
          },
        },
      }),
    );

    let transformFn: ((editor: unknown) => void) | undefined;
    let afterHook: (() => Promise<void>) | undefined;
    let profileCommand:
      | {
          name: string;
          execute: (input: {
            sessionID: string;
            prompt: { text: string };
            delivery: string;
          }) => Promise<void>;
        }
      | undefined;
    let reloads = 0;
    const switchedModels: unknown[] = [];
    const syntheticMessages: unknown[] = [];
    const prompts: unknown[] = [];

    const mockCtx = {
      location: { directory: dir },
      options: {},
      agent: {
        transform: async (fn: (editor: unknown) => void) => {
          transformFn = fn;
        },
        reload: async () => {
          reloads += 1;
          runTransform();
        },
      },
      skill: { transform: async () => {} },
      command: {
        transform: async (
          fn: (editor: { add: (def: NonNullable<typeof profileCommand>) => void }) => void,
        ) => {
          fn({
            add: (def) => {
              profileCommand = def;
            },
          });
        },
      },
      session: {
        switchModel: async (input: unknown) => {
          switchedModels.push(input);
        },
        synthetic: async (input: unknown) => {
          syntheticMessages.push(input);
        },
        prompt: async (input: unknown) => {
          prompts.push(input);
        },
      },
      permission: { hook: async () => {} },
      tool: {
        hook: async (event: string, fn: () => Promise<void>) => {
          if (event === 'execute.after') {
            afterHook = fn;
          }
        },
      },
    };

    await plugin.setup(mockCtx as never);

    const defaultReviewerModel = {
      providerID: 'claude-agent',
      id: 'opus',
      variant: 'high',
    };

    const runTransform = () => {
      const store = new Map<string, Record<string, unknown>>([
        ['build', {}],
        ['reviewer', { model: defaultReviewerModel }],
      ]);
      const editor = {
        get: (id: string) => store.get(id),
        update: (id: string, fn: (info: Record<string, unknown>) => void) => {
          const info = store.get(id) ?? {};

          store.set(id, info);
          fn(info);
        },
      };

      transformFn?.(editor);

      return store;
    };

    const first = runTransform();

    expect(first.get('worker')?.model).toEqual({
      providerID: 'anthropic',
      id: 'claude-sonnet-4-5',
      variant: 'low',
    });
    expect(first.get('reviewer')?.model).toEqual({
      providerID: 'openrouter',
      id: 'anthropic/claude-opus-4-5',
      variant: 'medium',
    });

    // Unchanged state triggers no reload.
    await afterHook?.();
    expect(reloads).toBe(0);

    // Switching profile via .agents/workflow.local.json triggers reload and updates models.
    writeFileSync(
      join(dir, '.agents', 'workflow.local.json'),
      JSON.stringify({ profile: 'thorough' }),
    );
    await afterHook?.();
    expect(reloads).toBe(1);

    const second = runTransform();

    expect(second.get('worker')?.model).toEqual({
      providerID: 'anthropic',
      id: 'claude-opus-4-5',
      variant: 'high',
    });
    // Omitted agents fall back to OpenCode's configured default model.
    expect(second.get('reviewer')?.model).toEqual(defaultReviewerModel);

    // `/profile <name>` writes .agents/workflow.local.json, reloads agents, and confirms synthetically.
    expect(profileCommand?.name).toBe('profile');
    await profileCommand?.execute({
      sessionID: 'sess-1',
      prompt: { text: 'fast' },
      delivery: 'immediate',
    });
    expect(JSON.parse(readFileSync(join(dir, '.agents', 'workflow.local.json'), 'utf8'))).toEqual({
      profile: 'fast',
    });
    expect(reloads).toBe(2);
    expect(syntheticMessages).toHaveLength(1);

    // `/profile` with no args delegates to the `profile` skill in the session.
    await profileCommand?.execute({
      sessionID: 'sess-1',
      prompt: { text: '' },
      delivery: 'immediate',
    });
    expect(prompts).toEqual([
      {
        sessionID: 'sess-1',
        text: '/profile',
        skills: [{ id: 'profile' }],
        delivery: 'immediate',
      },
    ]);
  } finally {
    if (prevHome === undefined) {
      delete process.env.HOME;
    } else {
      process.env.HOME = prevHome;
    }
  }
});
