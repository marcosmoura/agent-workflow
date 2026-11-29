// src/core/config.ts
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
var CONFIG_PATH = ".agents/workflow.json";
function findConfigRoot(start) {
  let dir = start;
  for (;; ) {
    if (existsSync(join(dir, CONFIG_PATH))) {
      return dir;
    }
    if (existsSync(join(dir, ".git"))) {
      return;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      return;
    }
    dir = parent;
  }
}
function loadConfig(start) {
  const root = findConfigRoot(start);
  if (!root) {
    return;
  }
  try {
    const config = JSON.parse(readFileSync(join(root, CONFIG_PATH), "utf8"));
    if (typeof config !== "object" || config === null || Array.isArray(config)) {
      return { root, config: {}, error: "the file must hold a JSON object" };
    }
    return { root, config };
  } catch (error) {
    return { root, config: {}, error: error instanceof Error ? error.message : String(error) };
  }
}

// src/core/guard.ts
var START = String.raw`(?:^|[;&|({\n]|\b(?:do|then|else)\b)\s*` + String.raw`(?:(?:\w+=\S*|env(?:\s+-\S+)*|time(?:\s+-p)?|nice(?:\s+-n\s*-?\d+|\s+-\d+)?|nohup|command|timeout(?:\s+-[ks]\s*\S+|\s+-[-\w]+(?:=\S+)?)*\s+\S+)\s+)*`;
var END = String.raw`(?=\s|$|[;&|)}])`;
var SLEEP = new RegExp(`${START}sleep\\s+\\d`, "m");
var GIT_WRITE = new RegExp(`${START}git(?:\\s+-[Cc]\\s+\\S+|\\s+--?[\\w-]+(?:=\\S+)?)*\\s+` + String.raw`(?:commit|push|pull|merge|rebase|checkout|switch|reset|add|clean|restore|cherry-pick|revert|` + String.raw`stash(?!\s+(?:list|show)\b)|worktree(?!\s+list\b)|branch\s+-[dDmM])` + END, "m");
function isWorker(agent) {
  return agent === "worker" || agent === "agent-workflow:worker";
}
var escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var isText = (value) => typeof value === "string" && value.trim() !== "";
var list = (value) => (Array.isArray(value) ? value : [value]).filter(isText).map((command) => command.trim());
function packageCommands(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return Object.values(value).flatMap((commands) => list(commands));
  }
  return list(value);
}
function describePackage(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const areas = Object.entries(value).map(([area, commands]) => `${area}: \`${list(commands).join("`, `")}\``).join("; ");
    return areas ? `Run the checks of the areas you changed instead (${areas}).` : "";
  }
  const commands = list(value);
  return commands.length ? `Run the package checks instead: \`${commands.join("`, `")}\`.` : "";
}
var unquote = (command) => command.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""');
function runs(command, check) {
  const words = check.trim().split(/\s+/).map((word) => escape(word).replaceAll("\\{package\\}", "\\S+")).join("\\s+");
  return new RegExp(`${START}${words}${END}`, "m").test(command);
}
function guardWorkerCommand(command, background, config = {}) {
  if (background) {
    return "no background commands. Run it in the foreground and wait for it, with a long timeout if it needs one.";
  }
  if (SLEEP.test(command)) {
    return "no sleep or polling. Run the command in the foreground and wait for it.";
  }
  if (GIT_WRITE.test(unquote(command))) {
    return "workers do not stage, commit, push, change branches or rewrite the working tree: other workers " + "may share it, and the lead commits from the index. Leave the changes uncommitted and report to the lead.";
  }
  const checks = typeof config.checks === "object" && config.checks !== null ? config.checks : {};
  const instead = describePackage(checks.package) || "Run the checks of the package you changed instead.";
  const packageCheck = packageCommands(checks.package).some((check) => runs(command, check));
  for (const gate of packageCheck ? [] : list(checks.gate)) {
    if (runs(command, gate)) {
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
    let pattern;
    try {
      pattern = new RegExp(rule.pattern, "m");
    } catch {
      continue;
    }
    if (pattern.test(command)) {
      return isText(rule.reason) ? rule.reason : `the repository does not let workers run this.`;
    }
  }
  return;
}

// src/core/lead.ts
var PLUGIN = "agent-workflow";
var AGENTS = ["spec-reviewer", "worker", "reviewer", "explorer"];
function agentName(harness, agent) {
  return harness === "claude" ? `${PLUGIN}:${agent}` : agent;
}
function skillName(harness, skill) {
  return harness === "claude" ? `${PLUGIN}:${skill}` : skill;
}
function modelLines(harness, agents) {
  if (harness !== "claude" || typeof agents !== "object" || agents === null) {
    return [];
  }
  const rows = Object.entries(agents).flatMap(([name, settings]) => {
    const parts = [
      typeof settings?.model === "string" ? `\`model: "${settings.model}"\`` : undefined,
      typeof settings?.effort === "string" ? `\`effort: "${settings.effort}"\`` : undefined
    ].filter(Boolean);
    const id = AGENTS.includes(name) ? agentName(harness, name) : name;
    return parts.length ? [`  - \`${id}\`: ${parts.join(", ")}`] : [];
  });
  return rows.length ? ["- When you start one of these subagents, pass these Agent tool parameters:", ...rows] : [];
}
function leadBrief(harness, loaded) {
  const skill = (name) => `\`${skillName(harness, name)}\``;
  const agent = (name) => `\`${agentName(harness, name)}\``;
  if (!loaded) {
    return [
      "# agent-workflow",
      "",
      `The agent-workflow plugin is installed, but this repository has no \`${CONFIG_PATH}\`.`,
      `If the user asks to set up the workflow, load the ${skill("workflow-setup")} skill. Otherwise ignore the plugin.`
    ].join(`
`);
  }
  return [
    "# agent-workflow",
    "",
    "This repository runs the agent workflow. You are the **lead**: you own decisions, specs, the roadmap, git and the conversation with the user. There is no orchestrator agent.",
    "",
    `- A question, an explanation or a fix of a line or two: just do it, unless the user asks for the workflow.`,
    `- Anything else, any request to run work through the workflow (whatever its size), and any request for a roadmap task ("the next task", a task ID): load the ${skill("workflow")} skill before you start, and follow it.`,
    `- Repository settings: \`${CONFIG_PATH}\`. Repository rules: \`AGENTS.md\`.`,
    `- Subagents: ${agent("spec-reviewer")}, ${agent("worker")}, ${agent("reviewer")} and ${agent("explorer")}. Subagents never start other agents and never commit.`,
    `- Before merging a branch that has a spec, or opening a PR for it, load the ${skill("workflow")} skill and run its merge gate. Every merge into the main branch is a squash merge, committed with the configured git identity.`,
    `- When subagents run in the background and report when they finish, wait by ending your turn with one line. That is waiting, not stopping: carry on when the report arrives. Never poll.`,
    ...harness === "antigravity" ? [
      `- Start a subagent with \`invoke_subagent\`, its name as the \`TypeName\`. Send it a follow-up with \`send_message\` to its conversation ID: it wakes with its context.`
    ] : [],
    ...modelLines(harness, loaded.config.agents),
    ...loaded.error ? [
      "",
      `**\`${CONFIG_PATH}\` is not valid (${loaded.error}).** Its settings, the worker guard's gate and its deny rules do not apply until it is fixed. Tell the user.`
    ] : []
  ].join(`
`);
}

// scripts/claude-hook.ts
async function readInput() {
  let text = "";
  for await (const chunk of process.stdin) {
    text += String(chunk);
  }
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}
var event = process.argv[2];
var input = await readInput();
var project = process.env.CLAUDE_PROJECT_DIR;
var cwd = input.cwd ?? project ?? process.cwd();
var loaded = loadConfig(cwd) ?? (project ? loadConfig(project) : undefined);
var reply = (output) => {
  console.log(JSON.stringify({ hookSpecificOutput: output }));
  process.exit(0);
};
if (event === "session-start") {
  reply({
    hookEventName: "SessionStart",
    additionalContext: leadBrief("claude", loaded)
  });
}
if (event === "pre-tool-use") {
  if (input.agent_type !== agentName("claude", "worker") || !loaded) {
    process.exit(0);
  }
  const reason = guardWorkerCommand(input.tool_input?.command ?? "", input.tool_input?.run_in_background === true, loaded?.config);
  if (reason) {
    reply({
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: `agent-workflow guard: ${reason}`
    });
  }
}
process.exit(0);
