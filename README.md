# agent-workflow

A lead-driven agent workflow for Claude Code and OpenCode, extracted from the Budget repository. The session you talk to is the **lead**: it sizes each request, writes a spec for substantial work and has it reviewed before you see it, builds the work inline or through one worker per sub-spec, reviews every change before it is committed, and keeps an optional roadmap of tasks in the order you set.

## What it ships

| Part                               | What it does                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------- |
| `skills/workflow`                  | The lead's flow: triage, spec, work, review, finish, merge gate, worktrees, checks          |
| `skills/write-spec`                | The spec format: layout, overview and sub-spec templates, status rules                      |
| `skills/roadmap`                   | Scope files, task IDs, statuses, the queue, picking "the next task"                         |
| `skills/workflow-setup`            | Sets the workflow up in a repository                                                        |
| `agents/spec-reviewer`, `reviewer` | Read-only reviews of a spec, and of finished work                                           |
| `agents/worker`                    | Implements one sub-spec with tests; never commits                                           |
| `agents/explorer`                  | Read-only answers with `file:line` references                                               |
| Lead brief                         | A short note in the lead's context that points it to the `workflow` skill                   |
| Worker guard                       | Refuses a worker's background commands, `sleep` polling, git writes and the repository gate |

The same Markdown files serve both harnesses. Claude Code loads them as a plugin (`.claude-plugin/`, `hooks/hooks.json`); OpenCode loads `src/opencode/index.ts`, which registers the agents and skills from those files, adds the lead brief to the `build` agent, and enforces the read-only roles and the guard through permission and tool hooks.

## Install

Both tools install the plugin straight from [github.com/marcosmoura/agent-workflow](https://github.com/marcosmoura/agent-workflow). The hooks need [Bun](https://bun.sh).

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

Agents carry the plugin prefix: `agent-workflow:worker`. Models: `explorer` on Haiku, `worker` on Sonnet, the reviewers on Opus.

### OpenCode

Add the plugin to the repository's `.opencode/opencode.jsonc`:

```jsonc
{
  "plugins": [
    {
      "package": "github:marcosmoura/agent-workflow#main",
      "options": {
        "disable": ["explore", "general"], // optional: agents to remove
        "restrictLead": true, // optional: the lead starts only the workflow's subagents
      },
    },
  ],
}
```

A branch (`#main`) follows updates; a tag or commit hash pins a version. Options: `disable` (agent IDs to remove), `restrictLead` (default `false`), `lead` (the lead agent, default `build`). The plugin sets no models: set them per agent in your config (`agents.worker.model`, ...).

While developing the plugin, point either tool at your clone instead: `claude --plugin-dir <clone>`, or a path to the clone in `plugins`.

## Set up a repository

Ask the lead to "set up the agent workflow". The `workflow-setup` skill reads the repository, asks you to confirm what it found, and writes:

- `.agents/workflow.json`: the repository's settings, such as its main branch, checks, worktree setup and roadmap switch. Every key and default is in [`schema/workflow.schema.json`](schema/workflow.schema.json), and [`templates/workflow.json`](templates/workflow.json) is an example.
- With the roadmap: `docs/roadmap/index.md` and one file per scope.
- A short `## Workflow` section in `AGENTS.md`.
- Optionally, `.agents/roles/<agent>.md`: repository rules for one role. Each agent reads its file after its own role. A repository-specific review check, for example, goes in `.agents/roles/reviewer.md`.

The plugin holds the rules. The repository holds only its settings, its data (specs, roadmap) and its own rules.

## Develop

```bash
bun install
bun run check   # tsc, bun test, claude plugin validate
```
