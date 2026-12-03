// Shell guard for the `worker` subagent, shared by the Claude Code hook and the
// OpenCode plugin.
//
// Workers that start a long test suite in the background and poll it with
// `sleep` spend one turn per poll, and a worker that runs the repository gate
// re-checks every package. Both cost far more than a foreground run of the
// focused checks. Parallel workers also share one worktree and the lead commits
// from its index, so a git command that stages, commits or rewrites the working
// tree breaks another worker's changes or the lead's commit. The guard refuses
// these commands and says what to do instead.

import type { Commands, PackageChecks, WorkflowConfig } from './config.ts';

// The start of a command: the beginning of the line or after a separator, then
// any environment assignments or wrappers such as `timeout 600` or `env`.
const START =
  String.raw`(?:^|[;&|({\n]|\b(?:do|then|else)\b)\s*` +
  String.raw`(?:(?:\w+=\S*|env(?:\s+-\S+)*|time(?:\s+-p)?|nice(?:\s+-n\s*-?\d+|\s+-\d+)?|nohup|command|timeout(?:\s+-[ks]\s*\S+|\s+-[-\w]+(?:=\S+)?)*\s+\S+)\s+)*`;
const END = String.raw`(?=\s|$|[;&|)}])`;
const SLEEP = new RegExp(`${START}sleep\\s+\\d`, 'm');
const GIT_WRITE = new RegExp(
  `${START}git(?:\\s+-[Cc]\\s+\\S+|\\s+--?[\\w-]+(?:=\\S+)?)*\\s+` +
    String.raw`(?:commit|push|pull|merge|rebase|checkout|switch|reset|add|clean|restore|cherry-pick|revert|` +
    String.raw`stash(?!\s+(?:list|show)\b)|worktree(?!\s+list\b)|branch\s+-[dDmM])` +
    END,
  'm',
);

export function isWorker(agent: string | undefined): boolean {
  return agent === 'worker' || agent === 'agent-workflow:worker';
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';

/** The commands of a `Commands` value, ignoring anything malformed. */
const list = (value: Commands | undefined): string[] =>
  (Array.isArray(value) ? value : [value]).filter(isText).map((command) => command.trim());

/** Every command of `checks.package`, whatever its form. */
function packageCommands(value: PackageChecks | undefined): string[] {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return Object.values(value).flatMap((commands) => list(commands));
  }

  return list(value as Commands | undefined);
}

/** How to name the package checks in a refusal. */
function describePackage(value: PackageChecks | undefined): string {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const areas = Object.entries(value)
      .map(([area, commands]) => `${area}: \`${list(commands).join('`, `')}\``)
      .join('; ');

    return areas ? `Run the checks of the areas you changed instead (${areas}).` : '';
  }

  const commands = list(value as Commands | undefined);

  return commands.length ? `Run the package checks instead: \`${commands.join('`, `')}\`.` : '';
}

/** Quoted text is an argument, never a command: `rg 'a|git push' docs` pushes nothing. */
const unquote = (command: string) => command.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""');

/** Matches `check` run as one of a command's commands. `{package}` stands for one word, never a separator. */
function matcher(check: string, flags: string): RegExp {
  const words = check
    .trim()
    .split(/\s+/)
    .map((word) => escape(word).replaceAll('\\{package\\}', '[^\\s;&|()]+'))
    .join('\\s+');

  return new RegExp(`(${START})${words}${END}`, flags);
}

/** Whether `command` runs `check` as one of its commands. */
const runs = (command: string, check: string): boolean => matcher(check, 'm').test(command);

/** `command` with every run of `check` replaced by a no-op `:`. */
const remove = (command: string, check: string): string =>
  command.replace(matcher(check, 'gm'), '$1:');

/** Returns the reason to refuse the command, or undefined to let it run. */
export function guardWorkerCommand(
  command: string,
  background: boolean,
  config: WorkflowConfig = {},
): string | undefined {
  if (background) {
    return 'no background commands. Run it in the foreground and wait for it, with a long timeout if it needs one.';
  }

  if (SLEEP.test(command)) {
    return 'no sleep or polling. Run the command in the foreground and wait for it.';
  }

  if (GIT_WRITE.test(unquote(command))) {
    return (
      'workers do not stage, commit, push, change branches or rewrite the working tree: other workers ' +
      'may share it, and the lead commits from the index. Leave the changes uncommitted and report to the lead.'
    );
  }

  const checks = typeof config.checks === 'object' && config.checks !== null ? config.checks : {};
  const instead =
    describePackage(checks.package) || 'Run the checks of the package you changed instead.';

  // A package check often starts like the gate (`npm run check -w {package}`), so take the
  // package checks out before looking for the gate in the rest of the command.
  const rest = packageCommands(checks.package).reduce(remove, command);

  for (const gate of list(checks.gate)) {
    if (runs(rest, gate)) {
      return `\`${gate}\` is part of the lead's gate: it checks the whole repository. ${instead}`;
    }
  }

  for (const entry of Array.isArray(checks.conditional) ? checks.conditional : []) {
    const check = entry?.command;

    if (isText(check) && runs(command, check)) {
      return `\`${check.trim()}\` is one of the lead's conditional checks. ${instead}`;
    }
  }

  for (const rule of Array.isArray(config.guard?.deny) ? config.guard.deny : []) {
    if (!isText(rule?.pattern)) {
      continue;
    }

    let pattern: RegExp;

    try {
      pattern = new RegExp(rule.pattern, 'm');
    } catch {
      continue;
    }

    if (pattern.test(command)) {
      return isText(rule.reason) ? rule.reason : `the repository does not let workers run this.`;
    }
  }

  return undefined;
}
