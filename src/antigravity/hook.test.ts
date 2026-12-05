import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The built hook, run the way Antigravity runs it (antigravity/hooks.json).
const hook = new URL('../../antigravity/scripts/hook.js', import.meta.url).pathname;

function repo(config?: object): string {
  const root = mkdtempSync(join(tmpdir(), 'agent-workflow-agy-'));

  mkdirSync(join(root, '.git'));

  if (config) {
    mkdirSync(join(root, '.agents'));
    writeFileSync(join(root, '.agents', 'workflow.json'), JSON.stringify(config));
  }

  return root;
}

/** A conversation folder; a subagent's holds the parent's `invoke_subagent` message. */
function conversation(typeName?: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'agent-workflow-conv-'));

  if (typeName) {
    const messages = join(dir, '.system_generated', 'messages');
    const argumentsJson = JSON.stringify({ Prompt: 'Do it', TypeName: typeName });

    mkdirSync(messages, { recursive: true });
    writeFileSync(join(messages, 'read.json'), '{}');
    writeFileSync(
      join(messages, 'a.json'),
      JSON.stringify({
        sourceMetadata: { tool: { toolCall: { name: 'invoke_subagent', argumentsJson } } },
      }),
    );
  }

  return dir;
}

const emptyHome = mkdtempSync(join(tmpdir(), 'agent-workflow-home-'));

async function run(event: string, input: object) {
  const proc = Bun.spawn(['node', hook, event], {
    stdin: new Blob([JSON.stringify(input)]),
    stdout: 'pipe',
    env: { ...process.env, HOME: emptyHome },
  });
  const out = await new Response(proc.stdout).text();

  return { code: await proc.exited, out: JSON.parse(out) };
}

const config = { checks: { gate: 'bun run check' } };
const command = (cwd: string, agent: string | undefined, CommandLine: string, extra = {}) => ({
  cwd,
  workspacePaths: [cwd],
  artifactDirectoryPath: conversation(agent),
  toolCall: { name: 'run_command', args: { CommandLine, ...extra } },
});

test('session-start gives the main agent the lead brief', async () => {
  const cwd = repo(config);
  const { out } = await run('session-start', {
    cwd,
    workspacePaths: [cwd],
    artifactDirectoryPath: conversation(),
  });

  expect(out.injectSteps[0].systemMessage.systemMessage).toContain('`invoke_subagent`');
});

test('session-start includes active Antigravity model profile parameters', async () => {
  const cwd = repo({
    ...config,
    profiles: {
      fast: {
        antigravity: {
          explorer: { model: 'flash_lite' },
          worker: { model: 'flash' },
          reviewer: { model: 'pro' },
        },
      },
    },
  });

  writeFileSync(join(cwd, '.agents', 'workflow.local.json'), JSON.stringify({ profile: 'fast' }));

  const { out } = await run('session-start', {
    cwd,
    workspacePaths: [cwd],
    artifactDirectoryPath: conversation(),
  });
  const msg = out.injectSteps[0].systemMessage.systemMessage as string;

  expect(msg).toContain('Active model profile: `fast`');
  expect(msg).toContain('`explorer`: `Model: "flash_lite"`');
  expect(msg).toContain('`worker`: `Model: "flash"`');
  expect(msg).toContain('`reviewer`: `Model: "pro"`');
});

test('session-start gives a subagent nothing', async () => {
  const cwd = repo(config);
  const { out } = await run('session-start', {
    cwd,
    artifactDirectoryPath: conversation('worker'),
  });

  expect(out).toEqual({});
});

test("pre-tool-use denies the worker's gate run and persistent commands", async () => {
  const cwd = repo(config);
  const gate = await run('pre-tool-use', command(cwd, 'worker', 'bun run check'));

  expect(gate.code).toBe(0);
  expect(gate.out.decision).toBe('deny');
  expect(gate.out.reason).toContain('agent-workflow guard');
  expect(
    (await run('pre-tool-use', command(cwd, 'worker', 'bun test', { RunPersistent: true }))).out
      .decision,
  ).toBe('deny');
  expect((await run('pre-tool-use', command(cwd, 'worker', 'bun test'))).out.decision).toBe(
    'allow',
  );
});

test('pre-tool-use lets the lead, other agents and unconfigured repositories through', async () => {
  const cwd = repo(config);

  expect((await run('pre-tool-use', command(cwd, undefined, 'git commit -m x'))).out).toEqual({
    decision: 'allow',
  });
  expect((await run('pre-tool-use', command(cwd, 'reviewer', 'git commit -m x'))).out).toEqual({
    decision: 'allow',
  });
  expect((await run('pre-tool-use', command(repo(), 'worker', 'git commit -m x'))).out).toEqual({
    decision: 'allow',
  });
});

test('pre-tool-use falls back to the workspace when the worktree has no settings', async () => {
  const project = repo(config);
  const input = { ...command(repo(), 'worker', 'bun run check'), workspacePaths: [project] };

  expect((await run('pre-tool-use', input)).out.decision).toBe('deny');
});

const subagentCall = (cwd: string, TypeName: string, extra = {}) => ({
  cwd,
  workspacePaths: [cwd],
  artifactDirectoryPath: conversation(),
  toolCall: { name: 'invoke_subagent', args: { TypeName, Prompt: 'Do it', Role: 'Helper', ...extra } },
});

test('pre-tool-use treats input without a workspace as an unconfigured repository', async () => {
  const input = {
    artifactDirectoryPath: conversation('worker'),
    toolCall: { name: 'run_command', args: { CommandLine: 'git commit -m x' } },
  };

  expect((await run('pre-tool-use', input)).out).toEqual({ decision: 'allow' });
});

test('pre-tool-use applies active Antigravity model profile to invoke_subagent', async () => {
  const cwd = repo({
    ...config,
    profile: 'fast',
    profiles: {
      fast: {
        antigravity: {
          explorer: { model: 'flash_lite' },
          worker: { model: 'flash' },
        },
      },
      thorough: {
        antigravity: {
          explorer: { model: 'flash' },
          worker: { model: 'pro' },
        },
      },
    },
  });

  // Applies repo default profile when Model is omitted or differs.
  expect((await run('pre-tool-use', subagentCall(cwd, 'explorer'))).out).toEqual({
    decision: 'allow',
    overwrite: { Model: 'flash_lite' },
  });
  expect((await run('pre-tool-use', subagentCall(cwd, 'worker', { Model: 'pro' }))).out).toEqual({
    decision: 'allow',
    overwrite: { Model: 'flash' },
  });

  // Does not overwrite when Model already matches.
  expect((await run('pre-tool-use', subagentCall(cwd, 'worker', { Model: 'flash' }))).out).toEqual({
    decision: 'allow',
  });

  // Leaves unconfigured agents and unconfigured repos untouched.
  expect((await run('pre-tool-use', subagentCall(cwd, 'reviewer'))).out).toEqual({
    decision: 'allow',
  });
  expect((await run('pre-tool-use', subagentCall(repo(), 'explorer'))).out).toEqual({
    decision: 'allow',
  });

  // Picks up local profile switches immediately.
  writeFileSync(
    join(cwd, '.agents', 'workflow.local.json'),
    JSON.stringify({ profile: 'thorough' }),
  );
  expect((await run('pre-tool-use', subagentCall(cwd, 'worker'))).out).toEqual({
    decision: 'allow',
    overwrite: { Model: 'pro' },
  });
});
