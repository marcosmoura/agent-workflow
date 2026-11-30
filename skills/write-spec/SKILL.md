---
name: write-spec
description: The spec format of the agent workflow - directory layout, overview and sub-spec templates, shippable and foundation sub-specs, status rules. Use when writing, splitting, updating the status of, or checking a spec in a repository that has `.agents/workflow.json`.
---

# Specs

Substantial work gets a spec directory, written by the lead (the `workflow` skill; skill names carry the `agent-workflow:` prefix in Claude Code). A simple task has no spec: its roadmap row describes it. Specs stay after merge as the record of decisions; the lasting description of how a feature works belongs in the feature docs (`paths.features`, default `docs/features`, when the repository has them), not in the spec.

An approved spec lands on the main branch before the work. Its `branch:` frontmatter names the branch where it is built, and with the roadmap on, the key named by `roadmap.specKey` (default `roadmap`; `backlog` in some repositories) names its tasks.

A repository may call sub-specs **parts**: the words mean the same here, and the rules apply alike.

**The repository's template wins.** When `<paths.specs>/TEMPLATE.md` exists, write the overview and sub-specs in its format, sections included; the templates below are the default and fill only what it leaves out. Keep the frontmatter keys this skill relies on (`branch`, the `roadmap.specKey` key, `status`).

## Layout

In `paths.specs` (default `docs/specs`):

```text
<yyyy-mm-dd>-<slug>/
  00-overview.md     # goal, non-goals, decisions, sub-specs table
  01-<sub-spec>.md   # one file per sub-spec, in dependency order
  02-<sub-spec>.md
```

A spec that is not split has one sub-spec. Split when the work will not fit one focused session. Each sub-spec can be built, tested, reviewed and committed on its own, and is one of two types:

- **shippable**: when it lands, the user can try something new or changed;
- **foundation**: nothing to try yet, but the base that later shippable sub-specs build on (a model, a migration, an API, a shared component).

## Writing it

- **Goal**: the current state, the user's request (quoted, with its date), then what is true after the spec.
- **Decisions**: numbered, each with a bold headline. Open with where they come from ("Decisions 1 to 4 come from the user on <date>; 5 and 6 from the spec review"). A decision you made while the user was away is marked `(lead)` and stays open to change.
- **Open questions**: none left without a recommendation. A question the user answers becomes a decision.
- **Requirements** are testable; **acceptance criteria** are checkboxes, and include the checks that must pass.
- **Names, paths and types** match the repository, or are marked new. Planned APIs are not shipped APIs: name an API as existing only when it is in the code; otherwise mark it new or planned.
- **Affected docs**: every doc the spec changes, each with what changes, including the roadmap files. Each sub-spec updates its docs in the same change. When the repository has `paths.features`, a sub-spec that ships behavior adds or updates its doc there, and its row in `paths.docsIndex` when that exists, in the same change.
- **Stop points**: only when the user wants the work to pause partway (to try a group of sub-specs before the rest, for example). List them in a `Stop points` section of the overview, each as "after sub-spec NN". Without the section, the work runs to the end.
- A command written in a spec must exist in the repository's manifests or in `AGENTS.md`.
- The repository may add sections or rules in `.agents/roles/spec-reviewer.md`; write the spec so it passes them.

## `00-overview.md`

```markdown
---
branch: feat/<slug>
roadmap: <SCOPE>-NN # roadmap on only, under the roadmap.specKey key: one task ID per scope the spec changes, comma-separated
---

# <Title>

## Goal

## Non-goals

## Decisions

## Sub-specs

| Sub-spec           | Type       | Package | Summary | Depends | Status |
| ------------------ | ---------- | ------- | ------- | ------- | ------ |
| [01](01-<name>.md) | foundation | …       | …       | —       | draft  |
| [02](02-<name>.md) | shippable  | …       | …       | 01      | draft  |

## Affected docs
```

## Sub-spec file (`NN-<name>.md`)

```markdown
---
type: shippable # shippable | foundation
status: draft # draft | in-progress | done | skipped
---

# NN — <Title>

## Scope

<!-- What the user can try when it lands (shippable), or what it lays down
     and which sub-specs build on it (foundation). Owning package. Files to
     start from. -->

## Requirements

## Acceptance criteria

- [ ] …

## Tests

## Notes
```

## Status rules

- `draft`: written, not started.
- `in-progress`: being built.
- `done`: built, reviewed and committed. Its acceptance criteria are ticked (`- [x]`) in the same commit.
- `skipped`: not built, by the user's decision, recorded in the overview's Decisions with its date and reason. Set only when the user decides it.
- Status lives in the sub-spec files' frontmatter. The overview's table mirrors it, and the lead keeps both in sync. Only the lead changes `status`.
- With the roadmap on, the spec's roadmap rows say whether it waits for approval, is ready, started or done (the `roadmap` skill).
- The merge gate (the `workflow` skill) blocks merging while a sub-spec is neither `done` nor `skipped`.
- Other files in a spec directory (reference material, measurements, review notes) are allowed; only `NN-*.md` files are sub-specs.
