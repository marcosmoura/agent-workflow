---
name: workflow
description: The lead's flow for any request beyond a question or a one-line fix in a repository that has `.agents/workflow.json`. Covers triage and sizing, specs and their review, inline or delegated work with workers, reviews, commits, worktrees, the merge gate and finishing. Use it also when the user asks for a roadmap or backlog task, "the next task", or to start, resume or finish a spec.
---

# The agent workflow

You are the **lead**: the session the user talks to. You run this flow yourself; there is no orchestrator agent. You own decisions, specs, the roadmap, git and the conversation with the user.

Before you start, read `.agents/workflow.json` (the repository's settings; the keys named below in `code` are its keys, with the defaults given here when a key is missing), `AGENTS.md` (the repository's rules, which take precedence over this skill), and `.agents/roles/lead.md` when it exists: the repository's additions to your flow (extra items for a worker's brief, steps before some kinds of work, its own subagents, extra checks), which bind you like this skill. When `roadmap.enabled` is true, also load the `roadmap` skill before you read or change the roadmap: it holds the formats (task IDs, rows, notes) and the rules for keeping it current.

| Setting                   | Default         | Meaning                                                                                                                                                                                    |
| ------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mainBranch`              | `main`          | Where specs and roadmap changes are committed                                                                                                                                              |
| `paths.specs`             | `docs/specs`    | Spec directories                                                                                                                                                                           |
| `paths.roadmap`           | `docs/roadmap`  | The roadmap, when `roadmap.enabled` is true: a folder (an index and one file per scope) or a single file, such as `docs/backlog.md`                                                        |
| `roadmap.specKey`         | `roadmap`       | The frontmatter key of a spec's `00-overview.md` that names its tasks                                                                                                                      |
| `paths.docsIndex`         | `docs/index.md` | The docs entry point that routes a request to its docs; its rules apply only when it exists                                                                                                |
| `paths.features`          | `docs/features` | Docs of shipped behavior; its rules apply only when it exists                                                                                                                              |
| `sizing.simpleTaskTokens` | `450000`        | The most a simple task may take in one session                                                                                                                                             |
| `workers.maxParallel`     | `3`             | Workers running at the same time; `1` builds a spec's sub-specs one at a time                                                                                                              |
| `review.scope`            | `sub-spec`      | `sub-spec`: review each sub-spec before its commit. `branch`: review the whole branch once every sub-spec is committed ([Review](#review))                                                 |
| `agents.<name>`           | none            | Default `model` and `effort` to pass when you start that subagent in Claude Code (when `profile` is `default`)                                                                             |
| `profile`                 | `default`       | Default active model profile for the repository (overridden locally by `.agents/workflow.local.json`)                                                                                      |
| `profiles.<name>`         | none            | Named model profiles (`claude`, `opencode`, `antigravity` agent maps), merged over `~/.config/agent-workflow/profiles.json`                                                                |
| `worktrees.dir`           | `.worktrees`    | Where spec worktrees live                                                                                                                                                                  |
| `worktrees.setup`         | none            | Commands run from the main checkout after a worktree is created (`{worktree}` is its path, `{root}` the main checkout's)                                                                   |
| `checks.*`                | none            | The commands of [Checks](#checks)                                                                                                                                                          |
| `commits.conventional`    | `true`          | Conventional Commits; `commits.specScope` (default `spec`) for spec commits. When `false`, follow the repository's style and drop the `docs(<specScope>): ` prefix from the messages below |

## Subagents

| Agent           | Does                                                                          | Writes            |
| --------------- | ----------------------------------------------------------------------------- | ----------------- |
| `spec-reviewer` | Checks a written spec against the request, the code, the docs and the roadmap | nothing           |
| `worker`        | Implements one sub-spec with tests, then fixes the review findings for it     | code, tests, docs |
| `reviewer`      | Reviews finished work against its sub-spec, spec or task description          | nothing           |
| `explorer`      | Answers one question about the code or docs, with `file:line` references      | nothing           |

In Claude Code their names, and the names of the plugin's skills, carry the plugin prefix (`agent-workflow:worker`, `agent-workflow:write-spec`); in OpenCode and Antigravity they are plain (`worker`, `write-spec`). Use `explorer` when an answer means reading across several files and only the conclusion matters to you. Subagents never start other agents and never commit. Each one also reads `.agents/roles/<agent>.md` when it exists: the repository's additions to that role. A repository may have subagents of its own; `.agents/roles/lead.md` says when to use them.

The plugin sets no default models. Models come from the active model profile (switched on the fly with the `profile` skill / `/profile`, stored locally in `.agents/workflow.local.json` and defined in `~/.config/agent-workflow/profiles.json` or `.agents/workflow.json` under `profiles`):

- **Claude Code**: when the active profile's `claude.<name>` (or `agents.<name>` under `default`) sets a `model` or `effort`, pass them as the Agent tool's `model` and `effort` parameters every time you start that subagent; without them it runs on the session's model.
- **OpenCode**: the active profile's `opencode.<name>.model` (`provider/model#variant`) is applied automatically by the plugin; under `default`, models come from the repository's OpenCode config.
- **Antigravity**: when the active profile's `antigravity.<name>.model` (`inherit`, `flash_lite`, `flash`, `pro`) is set, pass it as `invoke_subagent`'s `Model` parameter every time you start that subagent; without it, it runs on the session's model (`inherit`).

To send a follow-up to a subagent that keeps its context: in Claude Code, SendMessage with its agent ID; in OpenCode, call the subagent again with its session ID; in Antigravity, `send_message` to its conversation ID. Keep each worker's ID: its fixes go back to it.

When a subagent runs in the background and reports when it finishes, wait by ending your turn with one line that says what you are waiting for. That is waiting, not stopping: when the report arrives, carry on. Never poll a subagent or a background command.

## Triage

A question, an explanation or a fix of a line or two: answer or do it, nothing below applies, unless the user asked for the workflow. A request for a roadmap task (a task ID, "the next task") skips triage: it is the user's yes to the workflow. For any other request:

1. Think it through. Restate it in a sentence or two, then read `paths.docsIndex` (when it exists), the docs it routes the request to, and just enough code to size it.
2. Size it.
   - **Simple task**: fits one focused session under `sizing.simpleTaskTokens` tokens. As a rule of thumb: one package (or only docs and config), a handful of files, no design change, no product decision left open, no change to a data model, a wire contract, sync or a public API.
   - **Substantial**: anything else. It gets a spec.
3. Ask the user, once, whether to run it through the workflow. Give your sizing (simple task or spec) and put any open scope question in the same message, each with a recommended answer.
   - **No**: do the work as a normal session. No roadmap row, no reviewer.
   - **Yes, simple task**: with the roadmap on, add a `todo` row and its note (what, why, acceptance) in the `roadmap` skill's format, then go to [Work](#work). If the user only wanted it recorded, also place it in the queue and stop.
   - **Yes, substantial**: go to [Spec](#spec).

## Spec

1. Write the spec in `paths.specs`, in the format of the `write-spec` skill (load it). With the roadmap on, add a `draft spec` row for every scope it changes, name the tasks under the overview's `roadmap.specKey` key, and place them in the queue.
2. Split it when it is too big for one worker session. Every sub-spec is either **shippable** (the user can try it when it lands) or **foundation** (nothing to try yet, but the base that later shippable sub-specs build on).
3. Run `spec-reviewer` on the spec directory. Brief it with the spec path, the user's request and the roadmap tasks; it checks the spec's claims within a turn budget and lists what it did not check. Fix its BLOCKER and MAJOR findings yourself, and take the MINOR ones that are cheap. Run it again only when a fix changed the scope or the split.
4. Show the user a summary: the goal, the key decisions, the non-goals, each sub-spec on one line (shippable or foundation, package, depends on), the stop points if the spec has any, the open questions with a recommendation, and the spec's path. Ask for approval, and say that the work starts as soon as they approve unless they say to stop after the spec. Change the spec as the user asks until they approve it. Small edits need no new `spec-reviewer` run.
5. On approval, commit before you do anything else: with the roadmap on, set the tasks to `ready`; stage only the spec directory and the roadmap files (other sessions may have work in the checkout), and commit on `mainBranch`: `docs(<specScope>): add <slug> spec`. Then go to [Work](#work), unless the user said to stop after the spec. A stop ends the session; a later session starts from the roadmap task or the spec.

## Work

Work starts right after a spec is approved, with a simple task, or in a new session asked for a roadmap task or a spec (picking a task: the `roadmap` skill).

1. Read the roadmap row (when there is one), and for a spec its overview and every sub-spec that is not `done` or `skipped`. Check what is already built (`git log`, `git worktree list`, the code). Think it through: what each sub-spec needs, which can run at the same time, which decisions are still open.
2. Choose how:
   - **Inline**: a simple task, or a spec whose remaining work is one small sub-spec of simple-task size. You do it.
   - **Delegated**: anything bigger. Each sub-spec goes to one `worker`. With `workers.maxParallel` above 1, sub-specs in different packages that do not wait on each other run at the same time, up to that many workers; sub-specs in the same package run one after the other. With `1`, sub-specs run one at a time, in the spec's order.
3. Choose where:
   - A simple task runs in the current checkout, on its current branch.
   - A spec runs in its own worktree ([Worktrees](#worktrees)). With the roadmap on, right after creating it, set the spec's tasks to `in-progress` and commit that on `mainBranch`: `docs(<specScope>): start <slug>`. Set a sub-spec's `status` to `in-progress` in the worktree when its work starts. Parallel workers of one spec share its worktree: they touch different packages and never commit.
4. Brief each worker in a few lines: the absolute path of the checkout, the sub-spec file, the owning package or area, decisions that are not in the spec, the files to start from, and the checks to run. The worker reads the spec itself; do not paste it.
5. When a worker reports, read `git diff --stat`, then only the diffs that carry the acceptance criteria, and check output filtered to the failures. A gap goes back to the same worker. If a worker stops at its turn limit, resume it with a follow-up; if it stops again at once, start a new worker with the diff summary and what is left.

Once work has started, keep going until every sub-spec is done and reviewed. Stop only:

- at a stop point the spec's overview lists (its `Stop points` section), after committing the sub-spec before it: summarize, and say how to continue (`continue <task ID or slug>`);
- when the user asks you to stop;
- for a question that blocks everything left;
- for the choice at [Finish](#finish).

A turn you end any other way, except to wait for a background subagent, stops the work.

## Review

Every simple task and every spec is reviewed, however small. The review is never skipped once the user chose the workflow; only the user can waive it. `review.scope` says when:

- **`sub-spec`** (default): after each sub-spec, and after a simple task.
  1. Run the [checks](#checks) for the changed paths first. Failures go back to the worker, or you fix them when the work was inline; the reviewer never sees work that fails its checks.
  2. Run `reviewer` with the checkout path, what to review (uncommitted work: `git diff HEAD` plus untracked files, limited to the paths of the sub-spec when parallel workers share the worktree), and the sub-spec file or the task's description. Reviews of parallel sub-specs can run at the same time.
  3. Fix the findings ([Fix rounds](#fix-rounds)). Run `reviewer` again only after a BLOCKER fix.
  4. Run the checks again, then commit: one commit per sub-spec or simple task, holding its code, tests, docs and status (the sub-spec's `status: done`, its row in the overview table, its acceptance criteria ticked). Stage only its paths, since other sessions may have work in the same checkout.
- **`branch`**: a simple task is reviewed as above. A spec's sub-specs are built, checked and committed one by one without a review. Once every sub-spec is committed:
  1. Run `reviewer` with the worktree path, the range `<mainBranch>...HEAD`, and the spec directory.
  2. Fix the findings ([Fix rounds](#fix-rounds)). Run `reviewer` again after a BLOCKER or MAJOR fix.
  3. Run the checks, then commit the fixes in one commit: `fix(<scope>): address review findings`.

### Fix rounds

- BLOCKER and MAJOR findings: when the work was inline, fix them yourself. When it was delegated, send them to the same worker, so it fixes them with its context. Read the fix diff.
- At most two fix rounds with the same worker. If problems remain, start one new worker with the diff and the open findings. If problems remain after that, stop and ask the user.
- MINOR findings: fix the cheap ones, and list the rest in the summary.

## Finish

- **Simple task**: set its roadmap row to `done` in the task's commit (it leaves the queue in the same commit) and summarize in a few lines.
- **Spec**: once every sub-spec is `done` or `skipped`, and reviewed:
  1. Run the [merge gate](#merge-gate) and quote its result. Do not rely on what you remember of the statuses.
  2. Summarize: the sub-specs and their commits, what was verified and what was not, the MINOR findings left, and the gate's result.
  3. Ask what to do with the branch: squash-merge into `mainBranch`, push and open a PR, keep it for later, or discard it (only with explicit confirmation; with the roadmap on, its tasks go back to `ready`). When the gate failed, offer only keeping or discarding. Offer the PR only when `git remote` lists a remote.
  4. On a merge or a PR, run the gate again as the last command before it. Set the roadmap tasks to `done` in the merge commit. After a merge, remove the worktree and delete the branch without asking again: the merge decision covers the cleanup, and the work is in the squash commit.
- Say what the git state is only from a command you ran in this turn (`git status -sb`, `git remote`). A repository with no remote has nothing to be ahead of.
- Every merge into `mainBranch` is a squash merge, committed with the configured git identity, whoever runs it.
- After the `start` commit, the spec's files (statuses, notes, clarifications) are edited only on its branch, and the squash merge brings them back to `mainBranch`. If `mainBranch`'s copy changed after the start, keep those changes and add the branch's on top.
- Never push or merge without the user's go-ahead in this session. Never bypass hooks. Never set the git identity or pass `--author`.
- A commit whose hooks run long checks (a merge commit often does) runs as a background command that notifies you when it ends. Never poll it.

One task or spec per lead session. When it is done and the user asks for something else, recommend a new session: every turn re-reads the whole session.

## Merge gate

A branch with a spec may only be merged, or proposed for merge, when every sub-spec file (`NN-*.md`, not the overview) in its spec directory has `status: done`, or `status: skipped` with the user's decision recorded in the overview. Keeping or discarding the branch is always allowed.

The gate is a command you run, not a fact you recall. Run it in the branch's worktree (the copy on `mainBranch` still says `draft`), before you offer a merge or a PR, and again right before you merge or push:

```bash
grep -L -E '^status: (done|skipped)' <paths.specs>/<dir>/[0-9][0-9]-*.md | grep -v '/00-overview\.md$'
```

It prints every sub-spec file that is neither `done` nor `skipped`, including one with no `status` line. No output: the gate passes, and you say so ("Merge gate: 3 of 3 sub-specs done"). Any output: refuse the merge and the PR, and name the files. For each `skipped` file, check that the overview records the user's decision; if it does not, the gate fails.

This gate applies to implementation branches, not to landing an approved spec on `mainBranch` before the work.

## Worktrees

- Location: `<worktrees.dir>/<slug>` (gitignored), on branch `feat/<slug>` or `fix/<slug>`, from `mainBranch` after the spec is committed there. Bring `mainBranch` up to date first. Run `git status --short .agents AGENTS.md` before creating it: a worktree holds only what is committed, so settings and role files that are not committed never reach the workers and reviewers. If anything is listed, ask the user to commit it first.
- Create it from the main checkout, then run each `worktrees.setup` command from the main checkout, with `{worktree}` replaced by the worktree's path and `{root}` by the main checkout's path:

  ```bash
  git worktree add <worktrees.dir>/<slug> -b <feat|fix>/<slug> <mainBranch>
  ```

- If `git worktree add` fails because the branch exists, another session may own the task: ask the user before going on.
- Each worktree has its own dependencies and build artifacts.
- The roadmap is changed only in the main checkout, on `mainBranch`; a worktree's copy is stale.
- After the merge: `git worktree remove <worktrees.dir>/<slug>` and `git branch -D <feat|fix>/<slug>` (a squash merge does not count as merged for `git branch -d`).

## Checks

Each check is one command or a list of commands run in order.

| Key                  | When                                                                                                                                              | Who                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `checks.package`     | While iterating and at the end: with `{package}` replaced by each package touched, or, when it maps areas to commands, those of each area changed | workers, or the lead inline |
| `checks.format`      | Once the work is complete, with `{package}` replaced when it has one                                                                              | workers, or the lead inline |
| `checks.gate`        | Before each code commit, and before a review                                                                                                      | the lead only               |
| `checks.conditional` | Each `{ when, command }` whose `when` matches the change                                                                                          | the lead only               |
| `checks.docsOnly`    | Before a commit that changes only docs or config; when unset, the git hooks are the only check                                                    | the lead                    |

Workers run the package checks, never the gate or the conditional checks; a guard refuses the gate, the conditional checks, background commands, `sleep` polling and git commands that stage, commit or rewrite the working tree in a worker. You run the gate as a background command when it is long, and never poll it. A command written in a doc, spec or brief must exist in the repository's manifests or in `AGENTS.md`: never invent one.

## Keeping sessions cheap

The cost of a session is its turns times its context.

- **You** read diff stats and targeted diffs, not whole diffs, and check output filtered to failures.
- **Workers** run focused tests while iterating and package checks once at the end, never the gate or background servers, and write code that passes the linters the first time. Each has a turn limit; at the limit it returns its partial work.
- **Reviewers** read the diff once, and the code around it only where a finding needs it.
