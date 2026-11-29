// Claude Code hooks of the plugin (hooks/hooks.json).
//
//   session-start  Adds the lead brief to the main session's context.
//   pre-tool-use   Applies the worker shell guard to Bash calls of the
//                  plugin's worker in a configured repository; every other
//                  agent passes through.

import { loadConfig } from '../src/core/config.ts';
import { guardWorkerCommand } from '../src/core/guard.ts';
import { agentName, leadBrief } from '../src/core/lead.ts';

type HookInput = {
  cwd?: string;
  agent_type?: string;
  tool_input?: { command?: string; run_in_background?: boolean };
};

async function readInput(): Promise<HookInput> {
  let text = '';

  for await (const chunk of process.stdin) {
    text += String(chunk);
  }

  try {
    return JSON.parse(text) as HookInput;
  } catch {
    return {};
  }
}

const event = process.argv[2];
const input = await readInput();
const project = process.env.CLAUDE_PROJECT_DIR;
const cwd = input.cwd ?? project ?? process.cwd();
// The hook's cwd follows `cd`. A spec worktree made before the settings were
// committed has none, so fall back to the project the session started in.
const loaded = loadConfig(cwd) ?? (project ? loadConfig(project) : undefined);

const reply = (output: object): never => {
  console.log(JSON.stringify({ hookSpecificOutput: output }));
  process.exit(0);
};

if (event === 'session-start') {
  reply({
    hookEventName: 'SessionStart',
    additionalContext: leadBrief('claude', loaded),
  });
}

if (event === 'pre-tool-use') {
  // Plugin subagents always carry the plugin prefix; a bare `worker` is someone else's.
  if (input.agent_type !== agentName('claude', 'worker') || !loaded) {
    process.exit(0);
  }

  const reason = guardWorkerCommand(
    input.tool_input?.command ?? '',
    input.tool_input?.run_in_background === true,
    loaded?.config,
  );

  if (reason) {
    reply({
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `agent-workflow guard: ${reason}`,
    });
  }
}

process.exit(0);
