---
name: roadmap
description: The roadmap (or backlog) rules of the agent workflow - layouts, task IDs, statuses, dependencies, the ordered queue, picking "the next task", and keeping tasks current. Use when the user asks for the next task or a task by ID, when adding, withdrawing or finishing a task, or when a spec changes status, in a repository whose `.agents/workflow.json` has `roadmap.enabled` set to true.
---

# Roadmap

The roadmap lists the repository's tasks and the order to build them in. It lives at `paths.roadmap` (default `docs/roadmap`), in one of two layouts:

- **Folder** (the path is a directory): an `index.md` with the queue and the scopes, and one file per scope. For a repository with several areas that own work.
- **Single file** (the path is a Markdown file, such as `docs/backlog.md`): the queue, the tasks, the withdrawn tasks and the notes in one file, for one scope. The repository may call it a backlog; the rules are the same.

The rules are here; the repository's files hold only the data. If `roadmap.enabled` is not true, the repository has no roadmap: ignore this skill. In Claude Code the skills named here carry the `agent-workflow:` prefix (`agent-workflow:workflow`).

A task is either a **simple task**, described by its note, or **substantial**, which links its spec. A spec's own progress lives in its sub-spec files; a task's status summarises it. A spec's `00-overview.md` names its tasks under the frontmatter key `roadmap.specKey` (default `roadmap`).

## Folder layout

### `index.md`

```markdown
# Roadmap

Read when you decide what to build next, pick up a task, or write or finish a spec.

## Queue

Every open task, in the order the user set on <date> (<dated log of later reorderings>).

| #   | Tasks                                            | Work         |
| --- | ------------------------------------------------ | ------------ |
| 1   | [API-03](api.md#api-03), [WEB-04](web.md#web-04) | <short name> |

A row with several tasks is a chain: its tasks are built in the order shown.

### Not ordered yet

Open tasks the user has not placed in the queue:

- [WEB-05](web.md#web-05): <one line>, <when and why it was added>.

## Scopes

| Scope | Prefix | File             | Owns              |
| ----- | ------ | ---------------- | ----------------- |
| `api` | `API`  | [api.md](api.md) | <package or area> |

## Not yet specified

<!-- Agreed work that has no scope yet. -->

## Cross-scope chains

<!-- Optional: dependency chains that cross scopes (`DOM-03 → API-05`), for reading; the scope files hold the real dependencies. -->
```

A scope matches a commit scope that owns product work, and has a short ID prefix (`api` → `API`; it need not derive from the name), listed in the Scopes table's Prefix column.

### Scope file (`<scope>.md`)

```markdown
# <Scope> roadmap

Read when you pick or plan work on <package or area> (`<scope>` commits).

## Tasks

| ID     | Task                | Spec                                          | Depends on | Status |
| ------ | ------------------- | --------------------------------------------- | ---------- | ------ |
| API-01 | <what, in one line> | [<spec title>](../specs/<dir>/00-overview.md) | —          | done   |
| API-02 | <what, in one line> | —                                             | API-01     | todo   |

## Open tasks

### API-02

<Who asked, when, and in their words where it matters. What to do and why.>

Acceptance: <how to tell it is done, including the checks that must pass>.

## Done tasks

### API-01

<The note as it stood, plus anything worth keeping: what was left out and where it went.>

## Withdrawn

| ID  | Task | Withdrawn | Reason |
| --- | ---- | --------- | ------ |
```

- A note moves from "Open tasks" to "Done tasks" in the commit that sets its task `done`.
- Provenance stays visible: "(split out of API-02 on <date>)" in the Task cell, links to other scopes' tasks by anchor (`[WEB-04](web.md#web-04)`).

## Single-file layout

```markdown
# Backlog

Read when you decide what to build next, pick up a task, or add, start or finish one.

## Queue

Every open task, in the order the user set on <date> (<dated log of later reorderings>). The list order is the priority.

1. DECK-41 <title>
2. DECK-49 <title>

### Not ordered yet

Open tasks the user has not placed in the queue:

- DECK-32 <title>

## Tasks

| ID      | Title   | Status | Depends on | Spec                                 |
| ------- | ------- | ------ | ---------- | ------------------------------------ |
| DECK-01 | <title> | done   | —          | [<slug>](specs/<dir>/00-overview.md) |
| DECK-41 | <title> | todo   | —          | —                                    |

### Withdrawn

| ID      | Title   | Withdrawn | Reason                      |
| ------- | ------- | --------- | --------------------------- |
| DECK-07 | <title> | <date>    | <reason> ([note](#deck-07)) |

## Notes

### DECK-41

**<Title>**, asked by the user on <date>.

- What: <what to do>
- Why: <why>
- Acceptance: <how to tell it is done, including the checks that must pass>
```

- The list numbers carry no meaning: adding or removing an item needs no renumbering.
- Notes stay under `## Notes` when their task is done or withdrawn.
- A withdrawn task's note starts "Withdrawn on <date> (the table above). The note as it stood:".

## Both layouts

- The Spec cell is `—` for a simple task; otherwise a relative link from the roadmap file to the spec's `00-overview.md` in `paths.specs`.
- The order of the task table's rows sets no priority; only the queue does.

## Task IDs

`<PREFIX>-NN`. A new ID is the highest ID ever used, in the task tables and the withdrawn tables, plus one. An ID never changes, even when its package is renamed, and is never reused. In the folder layout, a spec that spans several scopes has one task per scope it changes, each in its own file, and every one links the same spec.

## Statuses

Dependencies are a separate column and never change the status.

| Status        | Meaning                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------- |
| `todo`        | A simple task, described in its note. The next step is to do it.                                        |
| `needs spec`  | Agreed substantial work with no spec yet. The next step is to write one.                                |
| `draft spec`  | A spec is written and waits for the user's approval.                                                    |
| `ready`       | The spec is approved and no work on it has started.                                                     |
| `in-progress` | Work has started: a worktree or branch exists, or a sub-spec of a spec on the main branch is committed. |
| `done`        | A simple task is committed; a spec has every sub-spec `done` or `skipped` and its branch merged.        |

A task that will not be built keeps its ID and moves to the withdrawn table, with the date and the reason, only when the user asks, in its own commit on the main branch. Its note is kept (see the layouts). It is never picked.

## Dependencies

"Depends on" lists task IDs. A dependency is met when that task is `done` and merged into the main branch: worktrees branch from it, so work that is not merged is not there. `<ID> sub-spec NN` (older rows may say `<ID> part NN`; it means the same) is also met only once that task's branch is merged. A dependency on a task of the same spec is met by the order of the spec's sub-specs and never holds the task back.

## Picking the next task

The queue is the priority order, set by the user. It holds only the order: a task's status, spec and dependencies are in its row. Read the roadmap on the main branch, in the main checkout.

- **"The next task"**, or "the next item of the roadmap": walk the queue from the top.
  - When a task is `in-progress`, ask the user one question: resume it here, or leave it (another session may own it) and take the next eligible task.
  - Otherwise pick the first task whose status is `todo`, `ready`, `draft spec` or `needs spec` and whose dependencies are all met; in a chain row, that is its first task that is not `done`.
  - Say which earlier tasks were skipped and which dependency holds each back.
- **"The next `<scope>` task"** (folder layout): the same walk, over the rows that have a task of that scope only. A chain row gives its first task of that scope; when an earlier task of the chain is not `done`, the row is skipped and that task is named as what holds it back.
- Tasks under "Not ordered yet" have no priority. They are never picked as "the next task"; ask the user to place them.
- **A named task** (`API-02`) is built as named. If a dependency is not met, report it and ask before going on.
- What to do: for `todo`, do the task. For `needs spec`, write the spec from the task's note and ask for approval. For `draft spec`, summarize the written spec and ask for approval. For `ready` and `in-progress`, build or resume it (the `workflow` skill).
- Tasks can run at the same time, in separate sessions, when neither depends on the other.

## Keeping it current

Only the lead changes a task's status, always in the main checkout and in a commit on the main branch made at once, so every session sees it:

- New simple task: a `todo` row, its "Depends on" and a note on what to do, why, and how to tell it is done. It turns `done` in the task's own commit.
- New agreed substantial work with no spec: a `needs spec` row with a note on what the user asked for, when, and in what order.
- A new spec: a task row (or `needs spec` turned into `draft spec`) for each scope it changes, and the `roadmap.specKey` line in its overview.
- Spec approved: `ready`, in the `add <slug> spec` commit.
- Work starts: `in-progress`, in the `start <slug>` commit on the main branch when the worktree is created, or with the first sub-spec's commit for a spec built on the main branch.
- Merge (or the last sub-spec committed on the main branch): `done`. Discard: back to `ready`.

The queue changes in the same commits:

- A new task that is not `done` in its own commit enters the queue at the place the user names. When the user named none, it goes under "Not ordered yet", and the lead asks where it belongs.
- A task leaves the queue in the commit that sets it `done` or withdraws it. A chain row keeps its tasks that are not `done`.
- Only the user reorders the queue. Each reordering is added, dated, to the queue's opening line.
