// src/antigravity/hook.ts
import { readdirSync, readFileSync as readFileSync3 } from "node:fs";
import { join as join3 } from "node:path";

// src/core/config.ts
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
var CONFIG_PATH = ".agents/workflow.json";
var LOCAL_CONFIG_PATH = ".agents/workflow.local.json";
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

// src/core/profiles.ts
import { existsSync as existsSync2, readFileSync as readFileSync2 } from "node:fs";
import { homedir } from "node:os";
import { join as join2 } from "node:path";
var DEFAULT_PROFILE = "default";
var ANTIGRAVITY_MODELS = new Set(["inherit", "flash_lite", "flash", "pro"]);
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function globalProfilesPath(home = homedir()) {
  return join2(home, ".config", "agent-workflow", "profiles.json");
}
function isAntigravityModel(value) {
  return typeof value === "string" && ANTIGRAVITY_MODELS.has(value);
}
function mergeHarnessMap(base, override) {
  const safeBase = isObject(base) ? base : undefined;
  const safeOverride = isObject(override) ? override : undefined;
  if (!safeBase && !safeOverride) {
    return;
  }
  const merged = {};
  for (const [agent, entry] of Object.entries(safeBase ?? {})) {
    if (isObject(entry)) {
      merged[agent] = { ...entry };
    }
  }
  for (const [agent, entry] of Object.entries(safeOverride ?? {})) {
    if (isObject(entry)) {
      merged[agent] = { ...merged[agent], ...entry };
    }
  }
  return merged;
}
function mergeProfiles(globalProfiles, repoProfiles) {
  const merged = {};
  for (const [name, entry] of Object.entries(isObject(globalProfiles) ? globalProfiles : {})) {
    if (isObject(entry)) {
      merged[name] = entry;
    }
  }
  for (const [name, repo] of Object.entries(isObject(repoProfiles) ? repoProfiles : {})) {
    if (!isObject(repo)) {
      continue;
    }
    const base = merged[name];
    if (!base) {
      merged[name] = repo;
      continue;
    }
    const claude = mergeHarnessMap(base.claude, repo.claude);
    const opencode = mergeHarnessMap(base.opencode, repo.opencode);
    const antigravity = mergeHarnessMap(base.antigravity, repo.antigravity);
    merged[name] = {
      ...typeof base.description === "string" ? { description: base.description } : {},
      ...typeof repo.description === "string" ? { description: repo.description } : {},
      ...claude ? { claude } : {},
      ...opencode ? { opencode } : {},
      ...antigravity ? { antigravity } : {}
    };
  }
  return merged;
}
function readJsonObject(path) {
  if (!existsSync2(path)) {
    return {};
  }
  try {
    const parsed = JSON.parse(readFileSync2(path, "utf8"));
    if (!isObject(parsed)) {
      return { error: `${path}: expected a JSON object` };
    }
    return { data: parsed };
  } catch (error) {
    return {
      error: `${path}: ${error instanceof Error ? error.message : String(error)}`
    };
  }
}
function loadLocalConfig(root) {
  const { data, error } = readJsonObject(join2(root, LOCAL_CONFIG_PATH));
  if (error) {
    return { config: {}, error };
  }
  if (!data) {
    return { config: {} };
  }
  if (data.profile !== undefined && typeof data.profile !== "string") {
    return {
      config: {},
      error: `${LOCAL_CONFIG_PATH}: "profile" must be a string`
    };
  }
  return { config: typeof data.profile === "string" ? { profile: data.profile } : {} };
}
function loadGlobalProfiles(home = homedir()) {
  const path = globalProfilesPath(home);
  const { data, error } = readJsonObject(path);
  if (error) {
    return { file: {}, error };
  }
  if (!data) {
    return { file: {} };
  }
  if (data.profile !== undefined && typeof data.profile !== "string") {
    return { file: {}, error: `${path}: "profile" must be a string` };
  }
  if (data.profiles !== undefined && !isObject(data.profiles)) {
    return { file: {}, error: `${path}: "profiles" must be an object` };
  }
  const profiles = data.profiles ?? {};
  if (Object.hasOwn(profiles, DEFAULT_PROFILE)) {
    return {
      file: {},
      error: `${path}: profile name "${DEFAULT_PROFILE}" is reserved`
    };
  }
  return {
    file: {
      ...typeof data.profile === "string" ? { profile: data.profile } : {},
      ...data.profiles ? { profiles } : {}
    }
  };
}
function resolveProfile(root, config, options = {}) {
  const errors = [];
  const globalResult = loadGlobalProfiles(options.home);
  if (globalResult.error) {
    errors.push(globalResult.error);
  }
  const localResult = root ? loadLocalConfig(root) : { config: {} };
  if (localResult.error) {
    errors.push(localResult.error);
  }
  const repoProfiles = isObject(config?.profiles) ? config.profiles : undefined;
  if (repoProfiles && Object.hasOwn(repoProfiles, DEFAULT_PROFILE)) {
    errors.push(`profile name "${DEFAULT_PROFILE}" is reserved`);
  }
  const sanitizedRepo = repoProfiles ? Object.fromEntries(Object.entries(repoProfiles).filter(([name]) => name !== DEFAULT_PROFILE)) : undefined;
  const profiles = mergeProfiles(globalResult.file.profiles, sanitizedRepo);
  const requested = localResult.config.profile ?? (typeof config?.profile === "string" ? config.profile : undefined) ?? globalResult.file.profile ?? DEFAULT_PROFILE;
  const baseClaude = isObject(config?.agents) ? config.agents : {};
  if (requested === DEFAULT_PROFILE) {
    return {
      active: DEFAULT_PROFILE,
      profiles,
      claude: baseClaude,
      opencode: {},
      antigravity: {},
      ...errors.length ? { error: errors.join("; ") } : {}
    };
  }
  const selected = profiles[requested];
  if (!selected) {
    const available = [DEFAULT_PROFILE, ...Object.keys(profiles)].join(", ");
    errors.push(`unknown profile "${requested}" (available: ${available})`);
    return {
      active: DEFAULT_PROFILE,
      profiles,
      claude: baseClaude,
      opencode: {},
      antigravity: {},
      error: errors.join("; ")
    };
  }
  const selectedClaude = isObject(selected.claude) ? selected.claude : undefined;
  const claude = { ...baseClaude };
  for (const [agent, entry] of Object.entries(selectedClaude ?? {})) {
    if (isObject(entry)) {
      claude[agent] = entry;
    }
  }
  return {
    active: requested,
    profiles,
    claude,
    opencode: isObject(selected.opencode) ? selected.opencode : {},
    antigravity: isObject(selected.antigravity) ? selected.antigravity : {},
    ...errors.length ? { error: errors.join("; ") } : {}
  };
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
function modelLines(harness, resolved, workersEnabled) {
  if (harness === "claude") {
    const rows = Object.entries(resolved.claude).flatMap(([name, settings]) => {
      if (!workersEnabled && name === "worker") {
        return [];
      }
      const parts = [
        typeof settings?.model === "string" ? `\`model: "${settings.model}"\`` : undefined,
        typeof settings?.effort === "string" ? `\`effort: "${settings.effort}"\`` : undefined
      ].filter(Boolean);
      const id = AGENTS.includes(name) ? agentName(harness, name) : name;
      return parts.length ? [`  - \`${id}\`: ${parts.join(", ")}`] : [];
    });
    return rows.length ? ["- When you start one of these subagents, pass these Agent tool parameters:", ...rows] : [];
  }
  if (harness === "antigravity") {
    const rows = Object.entries(resolved.antigravity).flatMap(([name, settings]) => {
      if (!workersEnabled && name === "worker" || !isAntigravityModel(settings?.model)) {
        return [];
      }
      return [`  - \`${name}\`: \`Model: "${settings.model}"\``];
    });
    return rows.length ? [
      "- When you start one of these subagents, pass these `invoke_subagent` parameters:",
      ...rows
    ] : [];
  }
  return [];
}
function leadBrief(harness, loaded, options) {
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
  const resolved = resolveProfile(loaded.root, loaded.config, options);
  const hasProfiles = resolved.active !== DEFAULT_PROFILE || Object.keys(resolved.profiles).length > 0;
  const workersEnabled = loaded.config.workers?.enabled !== false;
  const subagents = workersEnabled ? `${agent("spec-reviewer")}, ${agent("worker")}, ${agent("reviewer")} and ${agent("explorer")}` : `${agent("spec-reviewer")}, ${agent("reviewer")} and ${agent("explorer")}`;
  return [
    "# agent-workflow",
    "",
    "This repository runs the agent workflow. You are the **lead**: you own decisions, specs, the roadmap, git and the conversation with the user. There is no orchestrator agent.",
    "",
    `- A question, an explanation or a fix of a line or two: just do it, unless the user asks for the workflow.`,
    `- Anything else, any request to run work through the workflow (whatever its size), and any request for a roadmap task ("the next task", a task ID): load the ${skill("workflow")} skill before you start, and follow it.`,
    `- Repository settings: \`${CONFIG_PATH}\`. Repository rules: \`AGENTS.md\`.`,
    `- Subagents: ${subagents}. Subagents never start other agents and never commit.`,
    `- Before merging a branch that has a spec, or opening a PR for it, load the ${skill("workflow")} skill and run its merge gate. Every merge into the main branch is a squash merge, committed with the configured git identity.`,
    `- When subagents run in the background and report when they finish, wait by ending your turn with one line. That is waiting, not stopping: carry on when the report arrives. Never poll.`,
    ...harness === "antigravity" ? [
      `- Start a subagent with \`invoke_subagent\`, its name as the \`TypeName\`. Send it a follow-up with \`send_message\` to its conversation ID: it wakes with its context.`
    ] : [],
    ...hasProfiles ? [
      `- Active model profile: \`${resolved.active}\`. Use the ${skill("profile")} skill (\`/${skillName(harness, "profile")}\`) to view or switch model profiles on the fly.`
    ] : [],
    ...modelLines(harness, resolved, workersEnabled),
    ...loaded.error ? [
      "",
      `**\`${CONFIG_PATH}\` is not valid (${loaded.error}).** Its settings, the worker guard's gate and its deny rules do not apply until it is fixed. Tell the user.`
    ] : [],
    ...resolved.error ? ["", `**Model profile warning:** ${resolved.error}. Tell the user.`] : []
  ].join(`
`);
}

// src/antigravity/hook.ts
function readInput() {
  try {
    return JSON.parse(readFileSync3(0, "utf8"));
  } catch {
    return {};
  }
}
function subagentType(conversationDir) {
  if (!conversationDir) {
    return;
  }
  const dir = join3(conversationDir, ".system_generated", "messages");
  let files;
  try {
    files = readdirSync(dir).filter((file) => file.endsWith(".json"));
  } catch {
    return;
  }
  for (const file of files) {
    try {
      const message = JSON.parse(readFileSync3(join3(dir, file), "utf8"));
      const call = message.sourceMetadata?.tool?.toolCall;
      if (call?.name === "invoke_subagent" && call.argumentsJson) {
        const args = JSON.parse(call.argumentsJson);
        if (typeof args.TypeName === "string") {
          return args.TypeName;
        }
      }
    } catch {}
  }
  return;
}
var event = process.argv[2];
var input = readInput();
var project = input.workspacePaths?.[0];
var cwd = input.cwd ?? project;
var loaded = (cwd ? loadConfig(cwd) : undefined) ?? (project ? loadConfig(project) : undefined);
var agent = subagentType(input.artifactDirectoryPath);
var reply = (output) => {
  console.log(JSON.stringify(output));
  process.exit(0);
};
if (event === "session-start") {
  if (agent) {
    reply({});
  }
  reply({ injectSteps: [{ systemMessage: { systemMessage: leadBrief("antigravity", loaded) } }] });
}
if (event === "pre-tool-use") {
  if (agent !== "worker" || !loaded || input.toolCall?.name !== "run_command") {
    reply({ decision: "allow" });
  }
  const reason = guardWorkerCommand(input.toolCall?.args?.CommandLine ?? "", input.toolCall?.args?.RunPersistent === true, loaded?.config);
  reply(reason ? { decision: "deny", reason: `agent-workflow guard: ${reason}` } : { decision: "allow" });
}
reply({});
