// src/opencode/index.ts
import { existsSync as existsSync3, mkdirSync, readdirSync, readFileSync as readFileSync3, writeFileSync } from "node:fs";
import { dirname as dirname2, join as join3 } from "node:path";
import { fileURLToPath } from "node:url";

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

// src/core/frontmatter.ts
function parseFrontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!match) {
    return { data: {}, body: text };
  }
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!pair) {
      continue;
    }
    let value = pair[2].trim();
    if (/^(['"]).*\1$/.test(value)) {
      value = value.slice(1, -1).replaceAll("''", "'");
    }
    data[pair[1]] = value;
  }
  return { data, body: text.slice(match[0].length) };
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

// src/core/profiles.ts
import { existsSync as existsSync2, readFileSync as readFileSync2 } from "node:fs";
import { homedir } from "node:os";
import { join as join2 } from "node:path";
var DEFAULT_PROFILE = "default";
var OPENCODE_MODEL_REF = /^([^/\s#]+)\/([^\s#]+)(?:#([^\s#]+))?$/;
var ANTIGRAVITY_MODELS = new Set(["inherit", "flash_lite", "flash", "pro"]);
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function globalProfilesPath(home = homedir()) {
  return join2(home, ".config", "agent-workflow", "profiles.json");
}
function parseOpenCodeModel(ref) {
  const match = OPENCODE_MODEL_REF.exec(ref.trim());
  if (!match) {
    return;
  }
  const [, providerID, id, variant] = match;
  if (!providerID || !id) {
    return;
  }
  return variant ? { providerID, id, variant } : { providerID, id };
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

// src/opencode/index.ts
function findRoot(start) {
  for (let dir = start;; dir = dirname2(dir)) {
    if (existsSync3(join3(dir, ".claude-plugin"))) {
      return dir;
    }
    if (dirname2(dir) === dir) {
      return start;
    }
  }
}
var ROOT = findRoot(dirname2(fileURLToPath(import.meta.url)));
var READ_ONLY = new Set(["spec-reviewer", "reviewer", "explorer"]);
var SHELL_TOOLS = new Set(["bash", "shell"]);
var expand = (text) => text.replaceAll("${CLAUDE_PLUGIN_ROOT}", ROOT);
function withText(current, text, at) {
  if (typeof current === "object") {
    return { ...current, selected: withText(current.selected, text, at) };
  }
  if (!current) {
    return text;
  }
  return at === "start" ? `${text}

${current}` : `${current}

${text}`;
}
function readAgents() {
  const dir = join3(ROOT, "agents");
  return readdirSync(dir).filter((file) => file.endsWith(".md")).map((file) => {
    const { data, body } = parseFrontmatter(readFileSync3(join3(dir, file), "utf8"));
    return { id: data.name ?? file.slice(0, -3), data, body: expand(body).trim() };
  });
}
function readSkills() {
  const dir = join3(ROOT, "skills");
  return readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => {
    const path = join3(dir, entry.name, "SKILL.md");
    const { data, body } = parseFrontmatter(readFileSync3(path, "utf8"));
    return {
      id: entry.name,
      name: data.name ?? entry.name,
      description: data.description,
      path,
      content: expand(body).trim()
    };
  });
}
function profileSignature(resolved) {
  return JSON.stringify({
    active: resolved.active,
    opencode: resolved.opencode,
    error: resolved.error
  });
}
function sameModel(a, b) {
  return a?.providerID === b.providerID && a.id === b.id && a.variant === b.variant;
}
var opencode_default = {
  id: "agent-workflow",
  async setup(ctx) {
    const options = ctx.options ?? {};
    const lead = options.lead ?? "build";
    const loaded = loadConfig(ctx.location.directory);
    const agents = readAgents();
    const skills = readSkills();
    const readState = () => {
      const current = loadConfig(ctx.location.directory);
      const resolved = resolveProfile(current?.root, current?.config);
      return { current, resolved };
    };
    let lastSignature = profileSignature(readState().resolved);
    const syncProfile = async () => {
      const nextSignature = profileSignature(readState().resolved);
      if (nextSignature === lastSignature) {
        return false;
      }
      await ctx.agent.reload();
      lastSignature = nextSignature;
      return true;
    };
    const agentModel = async (agentID) => {
      const { data } = await ctx.agent.get({ agentID });
      return data.model;
    };
    const syncSession = async (sessionID, model) => {
      if (!model) {
        return;
      }
      const session = await ctx.session.get({ sessionID });
      if (!sameModel(session.model, model)) {
        await ctx.session.switchModel({ sessionID, model });
      }
    };
    await ctx.agent.transform((editor) => {
      const { current, resolved } = readState();
      lastSignature = profileSignature(resolved);
      for (const agent of agents) {
        editor.update(agent.id, (info) => {
          info.mode = "subagent";
          if (agent.data.description) {
            info.description = agent.data.description;
          }
          if (agent.data.maxTurns && info.steps === undefined) {
            info.steps = Number(agent.data.maxTurns);
          }
          info.instructions = withText(info.instructions, agent.body, "start");
        });
      }
      for (const [agentId, settings] of Object.entries(resolved.opencode)) {
        if (typeof settings?.model !== "string" || !editor.get(agentId)) {
          continue;
        }
        const parsed = parseOpenCodeModel(settings.model);
        if (!parsed) {
          continue;
        }
        editor.update(agentId, (info) => {
          info.model = parsed;
        });
      }
      if (editor.get(lead)) {
        editor.update(lead, (info) => {
          info.instructions = withText(info.instructions, leadBrief("opencode", current), "end");
        });
      }
    });
    await ctx.skill.transform((editor) => {
      for (const skill of skills) {
        editor.add(skill);
      }
    });
    await ctx.command.transform((editor) => {
      editor.add({
        name: "profile",
        description: "View or switch agent-workflow model profiles",
        execute: async (input) => {
          const arg = input.prompt.text.trim();
          const { current, resolved } = readState();
          const isValidTarget = arg === DEFAULT_PROFILE || arg.length > 0 && Object.hasOwn(resolved.profiles, arg);
          if (isValidTarget && current?.root) {
            const localPath = join3(current.root, LOCAL_CONFIG_PATH);
            mkdirSync(dirname2(localPath), { recursive: true });
            writeFileSync(localPath, `${JSON.stringify({ profile: arg }, null, 2)}
`);
            await ctx.agent.reload();
            lastSignature = profileSignature(readState().resolved);
            try {
              await syncSession(input.sessionID, await agentModel(lead));
            } catch {}
            await ctx.session.synthetic({
              sessionID: input.sessionID,
              text: `Switched model profile to \`${arg}\`.`,
              resume: false
            });
            return;
          }
          await ctx.session.prompt({
            sessionID: input.sessionID,
            text: arg ? `/profile ${arg}` : "/profile",
            skills: [{ id: "profile" }],
            delivery: input.delivery
          });
        }
      });
    });
    const workflowAgents = new Set(agents.map((agent) => agent.id));
    await ctx.permission.hook("evaluate", (event) => {
      if (event.effect === "deny" || !event.agent) {
        return;
      }
      const deny = (message) => {
        event.effect = "deny";
        event.message = `agent-workflow: ${message}`;
      };
      if (workflowAgents.has(event.agent)) {
        if (event.action === "subagent") {
          deny("subagents never start other agents. Report back to the lead.");
        } else if (READ_ONLY.has(event.agent) && event.action === "edit") {
          deny(`${event.agent} is read-only.`);
        }
        return;
      }
      if (event.agent === lead && options.restrictLead && loaded && event.action === "subagent") {
        const allowed = new Set(Array.isArray(options.subagents) ? options.subagents : []);
        const other = event.resources.find((resource) => !workflowAgents.has(resource) && !allowed.has(resource));
        if (other) {
          deny(`the lead starts only the workflow's subagents, not \`${other}\`.`);
        }
      }
    });
    await ctx.tool.hook("execute.before", (event) => {
      if (!loaded || !SHELL_TOOLS.has(event.tool) || !isWorker(event.agent)) {
        return;
      }
      const input = event.input ?? {};
      const background = input.background === true || input.pty === true;
      let reason;
      try {
        reason = guardWorkerCommand(input.command ?? "", background, loaded.config);
      } catch {
        return;
      }
      if (reason) {
        throw new Error(`agent-workflow guard: ${reason}`);
      }
      const schema = event.info?.input;
      const fields = schema?.properties ?? schema?.fields;
      if (fields && "wait" in fields && input.wait !== true) {
        event.input = { ...input, wait: true };
      }
    });
    await ctx.tool.hook("execute.before", async (event) => {
      if (event.tool !== "subagent") {
        return;
      }
      const input = event.input ?? {};
      try {
        await syncProfile();
        if (!input.sessionID || input.model) {
          return;
        }
        const child = await ctx.session.get({ sessionID: input.sessionID });
        const agentID = child.agent ?? input.agent;
        const model = (agentID ? await agentModel(agentID) : undefined) ?? (await ctx.session.get({ sessionID: event.sessionID })).model;
        await syncSession(input.sessionID, model);
      } catch {}
    });
    await ctx.tool.hook("execute.after", async (event) => {
      try {
        if (await syncProfile()) {
          await syncSession(event.sessionID, await agentModel(event.agent));
        }
      } catch {}
    });
  }
};
export {
  opencode_default as default
};
