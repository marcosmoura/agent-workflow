---
name: workflow-setup
description: Sets up the agent workflow in a repository - writes `.agents/workflow.json` from the repository's real commands, optionally creates the roadmap, and adds the AGENTS.md pointer. Use when the user asks to set up, install, configure or change the agent workflow in a repository.
---

# Set up the agent workflow

The plugin carries the rules (the `workflow`, `write-spec` and `roadmap` skills and the four subagents; in Claude Code their names carry the `agent-workflow:` prefix). A repository carries only its settings, its data and its own rules. Set it up in this order, and ask the user before anything you would have to guess.

## 1. Read the repository

Read `AGENTS.md` (or `CLAUDE.md`), the README, the manifests (`package.json`, `Cargo.toml`, `Makefile`, `justfile`, `pyproject.toml`, ...), the Git hook config and the docs index if there is one. Find:

- the main branch (`git symbolic-ref refs/remotes/origin/HEAD`, else `main`);
- the commands that check everything before a commit (the **gate**; a list when no single script runs them all), the commands that check one package (with the package as `{package}`) or one area (a map such as `{ "ui": [...], "native": [...] }` when the repository splits by area, not by package), the formatter (with `{package}` when it can format one package), a check for docs-only changes (leave it out when the git hooks already cover them), and extra checks that run only for some changes (end-to-end tests, for example);
- whether it is a monorepo, and how a package is named in the package command;
- the review habit: each sub-spec before its commit (`review.scope: "sub-spec"`, the default) or the whole branch at the end (`"branch"`);
- an existing task list (a roadmap folder, or a single backlog file), its layout, and the frontmatter key specs use to name their task (`roadmap.specKey`);
- an existing spec template (`<paths.specs>/TEMPLATE.md`), which the `write-spec` skill follows;
- whether `.gitignore` would hide `.agents/workflow.json` or `.agents/roles/` (for example an `.agents/*` line): `git check-ignore -v .agents/workflow.json`;
- whether commits follow Conventional Commits (a commitlint config, or the history: `git log --oneline -30`), and which scopes are allowed (a commitlint `scope-enum`): `commits.specScope` and the setup commit must use allowed scopes, so pick from them or ask;
- what a new worktree needs before it builds (installing dependencies, copying build caches).

Use only commands that exist in the repository. Never invent one: leave a key out instead, and say so.

## 2. Ask

In one message, with a recommendation for each:

- the commands you found, for the user to confirm;
- whether to keep a **roadmap** (an ordered queue of tasks; recommended when the repository has several packages or a long backlog), as a folder with scopes or a single file;
- where specs and docs live (defaults: `docs/specs`, `docs/roadmap`, `docs/index.md`, `docs/features`);
- the most workers at once (default 3; 1 builds a spec's sub-specs one at a time);
- which model and effort each subagent uses, and whether to define named model profiles (`profiles` in `.agents/workflow.json` or user-global `~/.config/agent-workflow/profiles.json`, switched on the fly with `/profile`). The plugin sets no default models. In Claude Code defaults go in `.agents/workflow.json` under `agents.<agent>` (`model`: `sonnet`, `opus`, `haiku` or `fable`; `effort`) or in `profiles.<name>.claude`; in OpenCode in `.opencode/opencode.jsonc` or `profiles.<name>.opencode` (`provider/model#variant`); in Antigravity in `profiles.<name>.antigravity` (`inherit`, `flash_lite`, `flash`, `pro`). Recommend a small model for `explorer`, a mid one for `worker` and the strongest for the reviewers;
- in OpenCode, whether to turn off the built-in `explore`, `general` and `plan` agents so the workflow's `explorer` is used and the lead is the only primary agent (`"disabled": true` under `agents.<name>` in `.opencode/opencode.jsonc`; a plugin cannot remove them, because config entries apply after plugins), and whether to let the lead start only the workflow's subagents (plugin option `restrictLead`, with the repository's own subagents in the `subagents` option).

## 3. Write

1. `.agents/workflow.json`, shaped like the example `${CLAUDE_PLUGIN_ROOT}/templates/workflow.json` (keep its `$schema` line; its commands are placeholders, never copy them), with only the keys that differ from the defaults or that the repository needs (the schema, with every key and default, is `${CLAUDE_PLUGIN_ROOT}/schema/workflow.schema.json`). Add a `guard.deny` rule for each command, besides the gate, that would run every package (an unfiltered test run, for example), with a reason that names the command to run instead.
2. With a new roadmap: `<paths.roadmap>/index.md` and one file per scope, or the single file, in the formats of the `roadmap` skill, with empty tables. An existing one stays as it is.
3. Create `paths.specs` with a `.gitkeep` if it does not exist.
4. Add the worktrees directory (default `.worktrees/`) and `.agents/workflow.local.json` (local active profile selection) to `.gitignore`, and the worktrees directory to the ignore lists of formatters and linters that would otherwise scan it. If `.gitignore` hides `.agents/workflow.json` or `.agents/roles/`, add `!` exceptions for them.
5. In `AGENTS.md`, add a short `## Workflow` section:

   ```markdown
   ## Workflow

   This repository uses the agent-workflow plugin (Claude Code, OpenCode and Antigravity). Its settings are in
   `.agents/workflow.json`. The session the user talks to is the lead: for anything beyond a question
   or a fix of a line or two, it follows the plugin's `workflow` skill.
   ```

6. Repository rules that only one role needs go in `.agents/roles/<agent>.md` (`lead`, `worker`, `reviewer`, `spec-reviewer`, `explorer`): plain Markdown that the agent reads after its own role. The lead's file holds additions to its flow, such as an item every worker brief needs or a step before some kind of work. A review check specific to this repository, for example, goes in `.agents/roles/reviewer.md`. Create these only for rules the user gives or that `AGENTS.md` already states for that role.
7. In Claude Code, the built-in explore agents can be turned off for this repository in `.claude/settings.json`: `"permissions": { "deny": ["Agent(Explore)", "Agent(general-purpose)"] }`, plus any other installed explore agent (for example `Agent(feature-dev:code-explorer)`). Ask first.

## 4. Check

Validate `.agents/workflow.json` as JSON, confirm each command in it exists, and show the user the files you wrote. Recommend committing now, and commit only when the user agrees: a spec worktree is created from the main branch, so settings and role files that are not committed there never reach workers or reviewers. With Conventional Commits, use `chore(agents): set up the agent workflow`, or another scope the repository allows.

The lead brief and the worker guard read the settings when a session starts. Tell the user to start a new session (in OpenCode, `/reload` also works; in Antigravity, a new conversation) before using the workflow.
