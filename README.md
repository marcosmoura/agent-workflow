# agent-workflow

A lead-driven agent workflow for Claude Code, OpenCode and Google Antigravity, extracted from the Budget repository. The session you talk to is the **lead**: it sizes each request, writes a spec for substantial work and has it reviewed before you see it, builds the work inline or through one worker per sub-spec, reviews every change before it is committed, and keeps an optional roadmap of tasks in the order you set.

## What it ships

| Part                               | What it does                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------- |
| `skills/workflow`                  | The lead's flow: triage, spec, work, review, finish, merge gate, worktrees, checks          |
| `skills/write-spec`                | The spec format: layout, overview and sub-spec templates, status rules                      |
| `skills/roadmap`                   | The roadmap or backlog: layouts, task IDs, statuses, the queue, picking "the next task"     |
| `skills/workflow-setup`            | Sets the workflow up in a repository                                                        |
| `agents/spec-reviewer`, `reviewer` | Read-only reviews of a spec, and of finished work                                           |
| `agents/worker`                    | Implements one sub-spec with tests; never commits                                           |
| `agents/explorer`                  | Read-only answers with `file:line` references                                               |
| Lead brief                         | A short note in the lead's context that points it to the `workflow` skill                   |
| Worker guard                       | Refuses a worker's background commands, `sleep` polling, git writes and the repository gate |

The same Markdown files serve both harnesses. Claude Code loads them as a plugin (`.claude-plugin/`, `hooks/hooks.json`); OpenCode loads `dist/opencode.js`, built from `src/opencode/index.ts`, which registers the agents and skills from those files, adds the lead brief to the `build` agent, and enforces the read-only roles and the guard through permission and tool hooks. Antigravity loads `antigravity/`, which `bun run build` generates from the same files: the skills, the agents in Antigravity's format (the reviewers and the explorer get no edit tools, and no agent can start another), and `hooks.json`, which runs `antigravity/scripts/hook.js` for the lead brief and the guard.

## Install

All three tools install the plugin straight from [github.com/marcosmoura/agent-workflow](https://github.com/marcosmoura/agent-workflow). The Claude Code hooks need Node.js; the repository ships them prebuilt in `dist/`.

### Claude Code

Add the repository as a marketplace once, then enable the plugin in each repository you want:

```bash
claude plugin marketplace add marcosmoura/agent-workflow
claude plugin install agent-workflow@agent-workflow --scope project
```

The project scope records the plugin in the repository's `.claude/settings.json`. So that teammates who clone the repository get it too, the same file needs to know the marketplace:

```json
{
  "extraKnownMarketplaces": {
    "agent-workflow": { "source": { "source": "github", "repo": "marcosmoura/agent-workflow" } }
  },
  "enabledPlugins": { "agent-workflow@agent-workflow": true }
}
```

Agents carry the plugin prefix: `agent-workflow:worker`. The plugin sets no models: subagents run on the session's model unless `.agents/workflow.json` sets them, and the lead passes them when it starts each one:

```json
{
  "agents": {
    "explorer": { "model": "haiku" },
    "worker": { "model": "sonnet", "effort": "medium" },
    "reviewer": { "model": "opus", "effort": "medium" },
    "spec-reviewer": { "model": "opus", "effort": "medium" }
  }
}
```

### OpenCode

Add the plugin to the repository's `.opencode/opencode.jsonc`:

```jsonc
{
  "plugins": [
    {
      "package": "github:marcosmoura/agent-workflow#main",
      "options": {
        "restrictLead": true, // optional: the lead starts only the workflow's subagents
      },
    },
  ],
  "agents": {
    // optional: turn off the built-in agents, so the workflow's explorer is used
    "plan": { "disabled": true },
    "explore": { "disabled": true },
    "general": { "disabled": true },
    // the plugin sets no models
    "worker": { "model": "<provider>/<model>" },
  },
}
```

A branch (`#main`) follows updates; a tag or commit hash pins a version. Options: `restrictLead` (default `false`), `subagents` (the repository's own subagents the lead may still start under `restrictLead`), `lead` (the lead agent, default `build`). Turn built-in agents off in the config itself (`"disabled": true`): OpenCode applies config entries after plugins, so a plugin cannot remove an agent that any config file names.

### Google Antigravity

Install the `antigravity/` folder of the repository, which works in the Antigravity App, CLI and IDE:

```bash
agy plugin install https://github.com/marcosmoura/agent-workflow/tree/main/antigravity
```

To enable it for one repository only, copy that folder to the repository's `.agents/plugins/agent-workflow/` instead. Install the subfolder, not the repository root: at the root, Antigravity converts the Claude Code plugin, and its hooks do not run there.

Agents and skills have plain names (`worker`, `/workflow`); the lead starts subagents with `invoke_subagent`. The guard applies to any subagent named `worker`, so a repository or another plugin with its own `worker` gets it too. Subagents run on the session's model: `agents` in `.agents/workflow.json` applies only to Claude Code. Antigravity tells a hook nothing about the agent it runs for, so the hook reads the subagent's start message from the conversation folder that Antigravity passes it. If a later Antigravity version stops writing that message, the guard stops applying to workers, and subagents get the lead brief too.

While developing the plugin, point each tool at your clone instead: `claude --plugin-dir <clone>`, a path to the clone in `plugins` for OpenCode, or `agy plugin install <clone>/antigravity`.

## Set up a repository

Ask the lead to "set up the agent workflow". The `workflow-setup` skill reads the repository, asks you to confirm what it found, and writes:

- `.agents/workflow.json`: the repository's settings, such as its main branch, checks, worktree setup and roadmap switch. Every key and default is in [`schema/workflow.schema.json`](schema/workflow.schema.json), and [`templates/workflow.json`](templates/workflow.json) is an example.
- With the roadmap: `docs/roadmap/index.md` and one file per scope, or a single file such as `docs/backlog.md`.
- A short `## Workflow` section in `AGENTS.md`.
- Optionally, `.agents/roles/<agent>.md`: repository rules for one role. Each agent reads its file after its own role. A repository-specific review check, for example, goes in `.agents/roles/reviewer.md`.

The plugin holds the rules. The repository holds only its settings, its data (specs, roadmap) and its own rules.

## Develop

```bash
bun install
bun run check   # build, format, lint, tsc, bun test, claude and agy plugin validate
```

`bun run build` bundles `src/` into `dist/` as Node-compatible JavaScript and generates `antigravity/`. Commit both with the change: installs from GitHub run them as they are, and a test fails when either is out of date. Never edit `antigravity/` by hand.
