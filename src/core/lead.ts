import { CONFIG_PATH, type Harness, type LoadedConfig } from './config.ts';
import {
  DEFAULT_PROFILE,
  isAntigravityModel,
  resolveProfile,
  type ResolvedProfile,
} from './profiles.ts';

export type { Harness };

const PLUGIN = 'agent-workflow';

export const AGENTS = ['spec-reviewer', 'worker', 'reviewer', 'explorer'] as const;

export function agentName(harness: Harness, agent: string): string {
  return harness === 'claude' ? `${PLUGIN}:${agent}` : agent;
}

export function skillName(harness: Harness, skill: string): string {
  return harness === 'claude' ? `${PLUGIN}:${skill}` : skill;
}

/** Subagent model parameters the lead passes when it starts each subagent. */
function modelLines(
  harness: Harness,
  resolved: ResolvedProfile,
  workersEnabled: boolean,
): string[] {
  if (harness === 'claude') {
    const rows = Object.entries(resolved.claude).flatMap(([name, settings]) => {
      if (!workersEnabled && name === 'worker') {
        return [];
      }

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

  if (harness === 'antigravity') {
    const rows = Object.entries(resolved.antigravity).flatMap(([name, settings]) => {
      if ((!workersEnabled && name === 'worker') || !isAntigravityModel(settings?.model)) {
        return [];
      }

      return [`  - \`${name}\`: \`Model: "${settings.model}"\``];
    });

    return rows.length
      ? [
          '- When you start one of these subagents, pass these `invoke_subagent` parameters:',
          ...rows,
        ]
      : [];
  }

  return [];
}

/**
 * The short brief the lead session always carries. The full flow lives in the
 * `workflow` skill, loaded only when a request needs it.
 */
export function leadBrief(
  harness: Harness,
  loaded: LoadedConfig | undefined,
  options?: { home?: string },
): string {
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

  const resolved = resolveProfile(loaded.root, loaded.config, options);
  const hasProfiles =
    resolved.active !== DEFAULT_PROFILE || Object.keys(resolved.profiles).length > 0;
  const workersEnabled = loaded.config.workers?.enabled !== false;
  const subagents = workersEnabled
    ? `${agent('spec-reviewer')}, ${agent('worker')}, ${agent('reviewer')} and ${agent('explorer')}`
    : `${agent('spec-reviewer')}, ${agent('reviewer')} and ${agent('explorer')}`;

  return [
    '# agent-workflow',
    '',
    'This repository runs the agent workflow. You are the **lead**: you own decisions, specs, the roadmap, git and the conversation with the user. There is no orchestrator agent.',
    '',
    `- A question, an explanation or a fix of a line or two: just do it, unless the user asks for the workflow.`,
    `- Anything else, any request to run work through the workflow (whatever its size), and any request for a roadmap task ("the next task", a task ID): load the ${skill('workflow')} skill before you start, and follow it.`,
    `- Repository settings: \`${CONFIG_PATH}\`. Repository rules: \`AGENTS.md\`.`,
    `- Subagents: ${subagents}. Subagents never start other agents and never commit.`,
    `- Before merging a branch that has a spec, or opening a PR for it, load the ${skill('workflow')} skill and run its merge gate. Every merge into the main branch is a squash merge, committed with the configured git identity.`,
    `- When subagents run in the background and report when they finish, wait by ending your turn with one line. That is waiting, not stopping: carry on when the report arrives. Never poll.`,
    ...(harness === 'antigravity'
      ? [
          `- Start a subagent with \`invoke_subagent\`, its name as the \`TypeName\`. Send it a follow-up with \`send_message\` to its conversation ID: it wakes with its context.`,
        ]
      : []),
    ...(hasProfiles
      ? [
          `- Active model profile: \`${resolved.active}\`. Use the ${skill('profile')} skill (\`/${skillName(harness, 'profile')}\`) to view or switch model profiles on the fly.`,
        ]
      : []),
    ...modelLines(harness, resolved, workersEnabled),
    ...(loaded.error
      ? [
          '',
          `**\`${CONFIG_PATH}\` is not valid (${loaded.error}).** Its settings, the worker guard's gate and its deny rules do not apply until it is fixed. Tell the user.`,
        ]
      : []),
    ...(resolved.error ? ['', `**Model profile warning:** ${resolved.error}. Tell the user.`] : []),
  ].join('\n');
}
