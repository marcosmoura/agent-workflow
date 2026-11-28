---
name: workflow
description: The lead's flow for any request beyond a question or a one-line fix in a repository that has `.agents/workflow.json`. Covers triage and sizing, specs and their review, inline or delegated work with workers, reviews, commits, worktrees, the merge gate and finishing. Use it also when the user asks for a roadmap task, "the next task", or to start, resume or finish a spec.
---

# The agent workflow

You are the **lead**: the session the user talks to. You run this flow yourself; there is no orchestrator agent. You own decisions, specs, the roadmap, git and the conversation with the user.

Before you start, read `.agents/workflow.json` (the repository's settings; the keys named below in `code` are its keys, with the defaults given here when a key is missing), `AGENTS.md` (the repository's rules, which take precedence over this skill), and `.agents/roles/lead.md` when it exists: the repository's additions to your flow (extra items for a worker's brief, steps before some kinds of work, extra checks), which bind you like this skill. When `roadmap.enabled` is true, also load the `roadmap` skill before you read or change any roadmap file: it holds the formats (task IDs, rows, notes) and the rules for keeping the roadmap current.

| Setting                   | Default         | Meaning                                                                                                                                                                                    |
| ------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mainBranch`              | `main`          | Where specs and roadmap changes are committed                                                                                                                                              |
| `paths.specs`             | `docs/specs`    | Spec directories                                                                                                                                                                           |
| `paths.roadmap`           | `docs/roadmap`  | Roadmap index and scope files, when `roadmap.enabled` is true                                                                                                                              |
| `paths.docsIndex`         | `docs/index.md` | The docs entry point that routes a request to its docs                                                                                                                                     |
| `paths.features`          | `docs/features` | Docs of shipped behavior                                                                                                                                                                   |
| `sizing.simpleTaskTokens` | `450000`        | The most a simple task may take in one session                                                                                                                                             |
| `workers.maxParallel`     | `3`             | Workers running at the same time                                                                                                                                                           |
| `worktrees.dir`           | `.worktrees`    | Where spec worktrees live                                                                                                                                                                  |
| `worktrees.setup`         | none            | Commands run from the main checkout after a worktree is created (`{worktree}` is its path, `{root}` the main checkout's)                                                                   |
| `checks.*`                | none            | The commands of [Checks](#checks)                                                                                                                                                          |
| `commits.conventional`    | `true`          | Conventional Commits; `commits.specScope` (default `spec`) for spec commits. When `false`, follow the repository's style and drop the `docs(<specScope>): ` prefix from the messages below |

## Subagents

| Agent           | Does                                                                          | Writes            |
| --------------- | ----------------------------------------------------------------------------- | ----------------- |
| `spec-reviewer` | Checks a written spec against the request, the code, the docs and the roadmap | nothing           |
| `worker`        | Implements one sub-spec with tests, then fixes the review findings for it     | code, tests, docs |
| `reviewer`      | Reviews finished work against its sub-spec or task description                | nothing           |
| `explorer`      | Answers one question about the code or docs, with `file:line` references      | nothing           |

In Claude Code their names, and the names of the plugin's skills, carry the plugin prefix (`agent-workflow:worker`, `agent-workflow:write-spec`); in OpenCode they are plain (`worker`, `write-spec`). Use `explorer` when an answer means reading across several files and only the conclusion matters to you. Subagents never start other agents and never commit. Each one also reads `.agents/roles/<agent>.md` when it exists: the repository's additions to that role.

To send a follow-up to a subagent that keeps its context: in Claude Code, SendMessage with its agent ID; in OpenCode, call the subagent again with its session ID. Keep each worker's ID: its fixes go back to it.

## Triage

A question, an explanation or a fix of a line or two: answer or do it, nothing below applies, unless the user asked for the workflow. For any other request:

1. Think it through. Restate it in a sentence or two, then read `paths.docsIndex` (when it exists), the docs it routes the request to, and just enough code to size it.
2. Size it.
   - **Simple task**: fits one focused session under `sizing.simpleTaskTokens` tokens. As a rule of thumb: one package (or only docs and config), a handful of files, no design change, no product decision left open, no change to a data model, a wire contract, sync or a public API.
   - **Substantial**: anything else. It gets a spec.
3. Ask the user, once, whether to run it through the workflow. Give your sizing (simple task or spec) and put any open scope question in the same message, each with a recommended answer.
   - **No**: do the work as a normal session. No roadmap row, no reviewer.
   - **Yes, simple task**: with the roadmap on, add a `todo` row and its note (what, why, acceptance) to the scope file it belongs to, in the `roadmap` skill's format, then go to [Work](#work). If the user only wanted it recorded, also place it in the queue and stop.
   - **Yes, substantial**: go to [Spec](#spec).

## Spec

1. Write the spec in `paths.specs`, in the format of the `write-spec` skill (load it). With the roadmap on, add a `draft spec` row to the scope file of every scope it changes, name the rows in the overview's `roadmap:` line, and place them in the queue.
2. Split it when it is too big for one worker session. Every sub-spec is either **shippable** (the user can try it when it lands) or **foundation** (nothing to try yet, but the base that later shippable sub-specs build on).
3. Run `spec-reviewer` on the spec directory. Brief it with the spec path, the user's request and the roadmap rows; it checks the spec's claims within a turn budget and lists what it did not check. Fix its BLOCKER and MAJOR findings yourself, and take the MINOR ones that are cheap. Run it again only when a fix changed the scope or the split.
4. Show the user a summary: the goal, the key decisions, the non-goals, each sub-spec on one line (shippable or foundation, package, depends on), the open questions with a recommendation, and the spec's path. Change the spec as the user asks until they approve it. Small edits need no new `spec-reviewer` run.
5. On approval, commit before you do anything else, even when the same message says to start the work: with the roadmap on, set the rows to `ready`; stage only the spec directory and the roadmap files (other sessions may have work in the checkout), and commit on `mainBranch`: `docs(<specScope>): add <slug> spec`. Then ask whether to start the work now or stop here, unless the user already said. A stop ends the session; a later session starts from the roadmap task or the spec.

## Work

Work starts with "start now" after a spec, with a simple task, or in a new session asked for a roadmap task or a spec (picking a task: the `roadmap` skill).

1. Read the roadmap row (when there is one), and for a spec its overview and every sub-spec that is not `done`. Check what is already built (`git log`, `git worktree list`, the code). Think it through: what each sub-spec needs, which can run at the same time, which decisions are still open.
2. Choose how:
   - **Inline**: a simple task, or a spec whose remaining work is one small sub-spec of simple-task size. You do it.
   - **Delegated**: anything bigger. Each sub-spec goes to one `worker`. Sub-specs in different packages that do not wait on each other run at the same time, up to `workers.maxParallel` workers. Sub-specs in the same package run one after the other.
3. Choose where:
   - A simple task runs in the current checkout, on its current branch.
   - A spec runs in its own worktree ([Worktrees](#worktrees)). With the roadmap on, right after creating it, set the spec's rows to `in-progress` and commit that on `mainBranch`: `docs(<specScope>): start <slug>`. Set a sub-spec's `status` to `in-progress` in the worktree when its work starts. Parallel workers of one spec share its worktree: they touch different packages and never commit.
4. Brief each worker in a few lines: the absolute path of the checkout, the sub-spec file, the owning package, decisions that are not in the spec, the files to start from, and the checks to run. The worker reads the spec itself; do not paste it.
5. When a worker reports, read `git diff --stat`, then only the diffs that carry the acceptance criteria, and check output filtered to the failures. A gap goes back to the same worker. If a worker stops at its turn limit, resume it with a follow-up; if it stops again at once, start a new worker with the diff summary and what is left.

Once work has started, keep going until every sub-spec is done and reviewed. A message without a tool call ends your turn and stops the work. Stop only for a question that blocks everything left, or the choice at [Finish](#finish).

## Review

After the work of a simple task, or of each code sub-spec, however small. The review is never skipped once the user chose the workflow; only the user can waive it.

1. Run `reviewer` with the checkout path, what to review (uncommitted work: `git diff HEAD` plus untracked files, limited to the paths of the sub-spec when parallel workers share the worktree), and the sub-spec file or the task's description. Reviews of parallel sub-specs can run at the same time.
2. BLOCKER and MAJOR findings: when the work was inline, fix them yourself. When it was delegated, send them to the same worker, so it fixes them with its context. Read the fix diff. Run `reviewer` again only after a BLOCKER fix.
3. MINOR findings: fix the cheap ones, and list the rest in the summary.
4. Run the [checks](#checks) that match the changed paths, then commit: one commit per sub-spec or simple task, holding its code, tests, docs and status (the sub-spec's `status: done`, its row in the overview table, its acceptance criteria ticked). Stage only its paths, since other sessions may have work in the same checkout.

## Finish

- **Simple task**: set its roadmap row to `done` in the task's commit (it leaves the queue in the same commit) and summarize in a few lines.
- **Spec**: once every sub-spec is `done`:
  1. Run the [merge gate](#merge-gate) and quote its result. Do not rely on what you remember of the statuses.
  2. Summarize: the sub-specs and their commits, what was verified and what was not, the MINOR findings left, and the gate's result.
  3. Ask what to do with the branch: squash-merge into `mainBranch` preserving the author, push and open a PR, keep it for later, or discard it (only with explicit confirmation). When the gate failed, offer only keeping or discarding. Offer the PR only when `git remote` lists a remote.
  4. On a merge or a PR, run the gate again as the last command before it. Set the roadmap rows to `done` in the merge commit, and remove the worktree and branch once the user agrees.
- Say what the git state is only from a command you ran in this turn (`git status -sb`, `git remote`). A repository with no remote has nothing to be ahead of.
- Every merge into `mainBranch` is a squash merge that preserves the original author, whoever runs it.
- When the spec's branch merges, keep `mainBranch`'s copy of the spec files and take only the code and status updates: the approved spec landed there first.
- Never push, merge or delete a branch without the user's go-ahead in this session. Never bypass hooks. Never set the git identity.
- A commit whose hooks run long checks (a merge commit often does) runs as a background command that notifies you when it ends. Never poll it.

One task or spec per lead session. When it is done and the user asks for something else, recommend a new session: every turn re-reads the whole session.

## Merge gate

A branch with a spec may only be merged, or proposed for merge, when every sub-spec file (`NN-*.md`, not the overview) in its spec directory has `status: done`. Keeping or discarding the branch is always allowed.

The gate is a command you run, not a fact you recall. Run it in the branch's worktree (the copy on `mainBranch` still says `draft`), before you offer a merge or a PR, and again right before you merge or push:

```bash
grep -L '^status: done' <paths.specs>/<dir>/[0-9][0-9]-*.md | grep -v '/00-overview\.md$'
```

It prints every sub-spec file that is not `done`, including one with no `status` line. No output: the gate passes, and you say so ("Merge gate: 3 of 3 sub-specs done"). Any output: refuse the merge and the PR, and name the files.

This gate applies to implementation branches, not to landing an approved spec on `mainBranch` before the work.

## Worktrees

- Location: `<worktrees.dir>/<slug>` (gitignored), on branch `feat/<slug>` or `fix/<slug>`, from `mainBranch` after the spec is committed there. Bring `mainBranch` up to date first. Run `git status --short .agents AGENTS.md` before creating it: a worktree holds only what is committed, so settings and role files that are not committed never reach the workers and reviewers. If anything is listed, ask the user to commit it first.
- Create it from the main checkout, then run each `worktrees.setup` command from the main checkout, with `{worktree}` replaced by the worktree's path and `{root}` by the main checkout's path:

  ```bash
  git worktree add <worktrees.dir>/<slug> -b <feat|fix>/<slug> <mainBranch>
  ```

- Each worktree has its own dependencies and build artifacts.
- After the merge: `git worktree remove <worktrees.dir>/<slug>`, and delete the branch if the user agrees.

## Checks

| Key                  | When                                                                     | Who                         |
| -------------------- | ------------------------------------------------------------------------ | --------------------------- |
| `checks.package`     | While iterating and at the end, per package (`{package}` is the package) | workers, or the lead inline |
| `checks.format`      | Once the work is complete                                                | workers, or the lead inline |
| `checks.gate`        | Before each code commit                                                  | the lead only               |
| `checks.conditional` | Each `{ when, command }` whose `when` matches the change                 | the lead only               |
| `checks.docsOnly`    | Before a commit that changes only docs or config                         | the lead                    |

Workers run the package checks, never the gate or the conditional checks; a guard refuses the gate, the conditional checks, background commands, `sleep` polling and git commands that stage, commit or rewrite the working tree in a worker. You run the gate once per sub-spec or simple task, as a background command when it is long, and never poll it. A command written in a doc, spec or brief must exist in the repository's manifests or in `AGENTS.md`: never invent one.

## Keeping sessions cheap

The cost of a session is its turns times its context.

- **You** read diff stats and targeted diffs, not whole diffs, and check output filtered to failures.
- **Workers** run focused tests while iterating and package checks once at the end, never the gate or background servers, and write code that passes the linters the first time. Each has a turn limit; at the limit it returns its partial work.
- **Reviewers** read the diff once, and the code around it only where a finding needs it.
