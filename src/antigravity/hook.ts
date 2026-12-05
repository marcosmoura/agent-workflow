// Antigravity hooks of the plugin (antigravity/hooks.json).
//
//   session-start  Adds the lead brief to the main agent's conversation.
//   pre-tool-use   Applies the worker shell guard to `run_command` calls of
//                  the plugin's worker in a configured repository, and applies
//                  the active model profile's `Model` to `invoke_subagent`
//                  calls; every other call passes through.
//
// Hook payloads do not name the agent. A subagent's conversation starts with
// the parent's `invoke_subagent` message, which Antigravity records in the
// conversation's folder (`artifactDirectoryPath`) before any hook of the
// subagent runs; its `TypeName` is the agent. The main agent has no such
// record. When the record cannot be read, the hook treats the agent as the
// lead: the brief is added and the guard does not apply.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadConfig } from '../core/config.ts';
import { guardWorkerCommand } from '../core/guard.ts';
import { leadBrief } from '../core/lead.ts';
import { isAntigravityModel, resolveProfile } from '../core/profiles.ts';

type HookInput = {
  cwd?: string;
  workspacePaths?: string[];
  artifactDirectoryPath?: string;
  toolCall?: {
    name?: string;
    args?: { CommandLine?: string; RunPersistent?: boolean; TypeName?: string; Model?: string };
  };
};

type Message = {
  sourceMetadata?: { tool?: { toolCall?: { name?: string; argumentsJson?: string } } };
};

function readInput(): HookInput {
  try {
    return JSON.parse(readFileSync(0, 'utf8')) as HookInput;
  } catch {
    return {};
  }
}

/** The subagent this conversation runs, or undefined for the main agent. */
function subagentType(conversationDir: string | undefined): string | undefined {
  if (!conversationDir) {
    return undefined;
  }

  const dir = join(conversationDir, '.system_generated', 'messages');
  let files: string[];

  try {
    files = readdirSync(dir).filter((file) => file.endsWith('.json'));
  } catch {
    return undefined;
  }

  for (const file of files) {
    try {
      const message = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Message;
      const call = message.sourceMetadata?.tool?.toolCall;

      if (call?.name === 'invoke_subagent' && call.argumentsJson) {
        const args = JSON.parse(call.argumentsJson) as { TypeName?: unknown };

        if (typeof args.TypeName === 'string') {
          return args.TypeName;
        }
      }
    } catch {
      // Not a message this hook understands.
    }
  }

  return undefined;
}

const event = process.argv[2];
const input = readInput();
const project = input.workspacePaths?.[0];
const cwd = input.cwd ?? project;
// The agent's cwd may be a spec worktree made before the settings were
// committed; fall back to the workspace the session opened. Without either,
// the repository is unknown: the hook's own cwd is the plugin's folder.
const loaded = (cwd ? loadConfig(cwd) : undefined) ?? (project ? loadConfig(project) : undefined);
const agent = subagentType(input.artifactDirectoryPath);

const reply = (output: object): never => {
  console.log(JSON.stringify(output));
  process.exit(0);
};

if (event === 'session-start') {
  if (agent) {
    reply({});
  }

  reply({ injectSteps: [{ systemMessage: { systemMessage: leadBrief('antigravity', loaded) } }] });
}

if (event === 'pre-tool-use') {
  if (input.toolCall?.name === 'invoke_subagent') {
    const typeName = input.toolCall.args?.TypeName;

    if (loaded && typeof typeName === 'string' && typeName) {
      const resolved = resolveProfile(loaded.root, loaded.config);
      const model = resolved.antigravity[typeName]?.model;

      if (isAntigravityModel(model) && input.toolCall.args?.Model !== model) {
        reply({ decision: 'allow', overwrite: { Model: model } });
      }
    }

    reply({ decision: 'allow' });
  }

  // `allow` hands the call on to the next hook and the user's permissions.
  if (agent !== 'worker' || !loaded || input.toolCall?.name !== 'run_command') {
    reply({ decision: 'allow' });
  }

  const reason = guardWorkerCommand(
    input.toolCall?.args?.CommandLine ?? '',
    input.toolCall?.args?.RunPersistent === true,
    loaded?.config,
  );

  reply(
    reason
      ? { decision: 'deny', reason: `agent-workflow guard: ${reason}` }
      : { decision: 'allow' },
  );
}

reply({});
