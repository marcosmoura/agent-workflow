import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The built hook, run the way Claude Code runs it (hooks/hooks.json).
const hook = new URL('../dist/claude-hook.js', import.meta.url).pathname;

function repo(config?: object): string {
  const root = mkdtempSync(join(tmpdir(), 'agent-workflow-hook-'));

  mkdirSync(join(root, '.git'));

  if (config) {
    mkdirSync(join(root, '.agents'));
    writeFileSync(join(root, '.agents', 'workflow.json'), JSON.stringify(config));
  }

  return root;
}

const emptyHome = mkdtempSync(join(tmpdir(), 'agent-workflow-home-'));

async function run(event: string, input: object, env: Record<string, string> = {}) {
  const proc = Bun.spawn(['node', hook, event], {
    stdin: new Blob([JSON.stringify(input)]),
    stdout: 'pipe',
    env: { ...process.env, HOME: emptyHome, CLAUDE_PROJECT_DIR: '', ...env },
  });
  const out = await new Response(proc.stdout).text();

  return { code: await proc.exited, out: out ? JSON.parse(out) : undefined };
}

const config = { checks: { gate: 'bun run check' } };
const bash = (cwd: string, agent: string, command: string) => ({
  cwd,
  agent_type: agent,
  tool_input: { command },
});

test('session-start gives the lead brief', async () => {
  const { out } = await run('session-start', { cwd: repo(config) });

  expect(out.hookSpecificOutput.additionalContext).toContain('`agent-workflow:workflow`');
});

test('session-start applies the local active model profile', async () => {
  const cwd = repo({
    ...config,
    agents: { worker: { model: 'sonnet' } },
    profiles: {
      thorough: {
        claude: { worker: { model: 'opus', effort: 'high' } },
      },
    },
  });

  writeFileSync(
    join(cwd, '.agents', 'workflow.local.json'),
    JSON.stringify({ profile: 'thorough' }),
  );

  const { out } = await run('session-start', { cwd });
  const ctx = out.hookSpecificOutput.additionalContext as string;

  expect(ctx).toContain('Active model profile: `thorough`');
  expect(ctx).toContain('`agent-workflow:worker`: `model: "opus"`, `effort: "high"`');
});

test("pre-tool-use denies the plugin worker's gate run", async () => {
  const { code, out } = await run(
    'pre-tool-use',
    bash(repo(config), 'agent-workflow:worker', 'bun run check'),
  );

  expect(code).toBe(0);
  expect(out.hookSpecificOutput.permissionDecision).toBe('deny');
});

test('pre-tool-use ignores other agents and unconfigured repositories', async () => {
  expect((await run('pre-tool-use', bash(repo(config), 'worker', 'git commit -m x'))).out).toBe(
    undefined,
  );
  expect(
    (await run('pre-tool-use', bash(repo(), 'agent-workflow:worker', 'git commit -m x'))).out,
  ).toBe(undefined);
});

test('pre-tool-use falls back to the project when the worktree has no settings', async () => {
  const project = repo(config);
  const worktree = repo();
  const { out } = await run(
    'pre-tool-use',
    bash(worktree, 'agent-workflow:worker', 'bun run check'),
    { CLAUDE_PROJECT_DIR: project },
  );

  expect(out.hookSpecificOutput.permissionDecision).toBe('deny');
});
