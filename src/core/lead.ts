import { CONFIG_PATH, type LoadedConfig, type WorkflowConfig } from './config.ts';

export type Harness = 'claude' | 'opencode' | 'antigravity';

const PLUGIN = 'agent-workflow';

export const AGENTS = ['spec-reviewer', 'worker', 'reviewer', 'explorer'] as const;

export function agentName(harness: Harness, agent: string): string {
  return harness === 'claude' ? `${PLUGIN}:${agent}` : agent;
}

export function skillName(harness: Harness, skill: string): string {
  return harness === 'claude' ? `${PLUGIN}:${skill}` : skill;
}

/** In Claude Code, the model and effort the lead passes when it starts each subagent. */
function modelLines(harness: Harness, agents: WorkflowConfig['agents']): string[] {
  if (harness !== 'claude' || typeof agents !== 'object' || agents === null) {
    return [];
  }

  const rows = Object.entries(agents).flatMap(([name, settings]) => {
    const parts = [
      typeof settings?.model === 'string' ? `\`model: "${settings.model}"\`` : undefined,
      typeof settings?.effort === 'string' ? `\`effort: "${settings.effort}"\`` : undefined,
    ].filter(Boolean);
    const id = (AGENTS as readonly string[]).includes(name) ? agentName(harness, name) : name;

    return parts.length ? [`  - \`${id}\`: ${parts.join(', ')}`] : [];
  });

  return rows.length
    ? ['- When you start one of these subagents, pass these Agent tool parameters:', ...rows]
    : [];
}

/**
 * The short brief the lead session always carries. The full flow lives in the
 * `workflow` skill, loaded only when a request needs it.
 */
export function leadBrief(harness: Harness, loaded: LoadedConfig | undefined): string {
  const skill = (name: string) => `\`${skillName(harness, name)}\``;
  const agent = (name: string) => `\`${agentName(harness, name)}\``;

  if (!loaded) {
    return [
      '# agent-workflow',
      '',
      `The agent-workflow plugin is installed, but this repository has no \`${CONFIG_PATH}\`.`,
      `If the user asks to set up the workflow, load the ${skill('workflow-setup')} skill. Otherwise ignore the plugin.`,
    ].join('\n');
  }

  return [
    '# agent-workflow',
    '',
    'This repository runs the agent workflow. You are the **lead**: you own decisions, specs, the roadmap, git and the conversation with the user. There is no orchestrator agent.',
    '',
    `- A question, an explanation or a fix of a line or two: just do it, unless the user asks for the workflow.`,
    `- Anything else, any request to run work through the workflow (whatever its size), and any request for a roadmap task ("the next task", a task ID): load the ${skill('workflow')} skill before you start, and follow it.`,
    `- Repository settings: \`${CONFIG_PATH}\`. Repository rules: \`AGENTS.md\`.`,
    `- Subagents: ${agent('spec-reviewer')}, ${agent('worker')}, ${agent('reviewer')} and ${agent('explorer')}. Subagents never start other agents and never commit.`,
    `- Before merging a branch that has a spec, or opening a PR for it, load the ${skill('workflow')} skill and run its merge gate. Every merge into the main branch is a squash merge, committed with the configured git identity.`,
    `- When subagents run in the background and report when they finish, wait by ending your turn with one line. That is waiting, not stopping: carry on when the report arrives. Never poll.`,
    ...(harness === 'antigravity'
      ? [
          `- Start a subagent with \`invoke_subagent\`, its name as the \`TypeName\`. Send it a follow-up with \`send_message\` to its conversation ID: it wakes with its context.`,
        ]
      : []),
    ...modelLines(harness, loaded.config.agents),
    ...(loaded.error
      ? [
          '',
          `**\`${CONFIG_PATH}\` is not valid (${loaded.error}).** Its settings, the worker guard's gate and its deny rules do not apply until it is fixed. Tell the user.`,
        ]
      : []),
  ].join('\n');
}
