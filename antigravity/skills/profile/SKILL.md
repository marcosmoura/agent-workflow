---
name: profile
description: View, switch, create or edit named model profiles for agent-workflow subagents on the fly across Claude Code, OpenCode and Antigravity. Use when the user invokes `/profile`, asks to switch or tweak subagent models, or wants to manage model profiles.
---

# Model profiles

Named profiles let the user switch every subagent's model combination at once without editing committed repository files.

## Where profiles live

| File                                            | Role                                                                                      |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `~/.config/agent-workflow/profiles.json`        | User-global profiles shared across repositories; may also set a default `"profile"`       |
| `.agents/workflow.json` (`profiles`, `profile`) | Repository profiles (merged over global profiles) and optional repository default profile |
| `.agents/workflow.local.json` (`profile`)       | Local uncommitted active profile selection (gitignored; highest precedence)               |

Precedence for the active profile name: `.agents/workflow.local.json` → `.agents/workflow.json` → `~/.config/agent-workflow/profiles.json` → `"default"`.

`"default"` is reserved and means no named profile is active: Claude Code uses `.agents/workflow.json`'s `agents` (or the session's model), OpenCode uses its own config, and Antigravity uses the session's model (`inherit`).

Any harness or agent omitted from a profile automatically falls back to its defaults: in Claude Code, unspecified agents (or an omitted `claude` block) fall back to `.agents/workflow.json`'s `agents`; in OpenCode, unspecified agents fall back to `opencode.jsonc`; in Antigravity, unspecified agents fall back to the session's model (`inherit`).

When a repository profile shares a name with a global profile, the repository entry merges over the global one (`description` and each harness map merged by agent name, then by field).

## Profile format

Each profile defines per-harness agent model combinations:

```json
{
  "profiles": {
    "fast": {
      "description": "Lower-cost, faster models for routine work",
      "claude": {
        "explorer": { "model": "haiku" },
        "worker": { "model": "sonnet", "effort": "low" },
        "reviewer": { "model": "sonnet", "effort": "medium" },
        "spec-reviewer": { "model": "sonnet", "effort": "medium" }
      },
      "opencode": {
        "explorer": { "model": "anthropic/claude-haiku-4-5" },
        "worker": { "model": "anthropic/claude-sonnet-4-5#low" },
        "reviewer": { "model": "anthropic/claude-sonnet-4-5#medium" },
        "spec-reviewer": { "model": "anthropic/claude-sonnet-4-5#medium" }
      },
      "antigravity": {
        "explorer": { "model": "flash_lite" },
        "worker": { "model": "flash" },
        "reviewer": { "model": "flash" },
        "spec-reviewer": { "model": "flash" }
      }
    }
  }
}
```

Per-harness values:

- **`claude`**: `model` (`sonnet`, `opus`, `haiku`, `fable`, or a full model ID) and optional `effort` (`low`, `medium`, `high`, `xhigh`, `max`).
- **`opencode`**: `model` in `provider/model` or `provider/model#variant` format.
- **`antigravity`**: `model` one of `inherit`, `flash_lite`, `flash`, `pro`.

## How to handle `/profile`

1. **Read the current state**: read `.agents/workflow.json` (if present), `.agents/workflow.local.json` (if present), and `~/.config/agent-workflow/profiles.json` (if present). Compute the merged profiles and the active profile.
2. **No argument (`/profile`)**:
   - Show the active profile and the effective role → model mapping for the current harness.
   - List every available profile (`default` plus all merged profiles) with its description and model mapping for the current harness.
   - Ask which profile to switch to (or whether to create or edit one).
3. **Switch (`/profile <name>` or `/profile default`)**:
   - Verify `<name>` is `default` or exists in the merged profiles. If it does not exist, list the available names and stop without writing.
   - Write `{ "profile": "<name>" }` to `.agents/workflow.local.json`.
   - Ensure `.agents/workflow.local.json` is ignored by git (`git check-ignore -q .agents/workflow.local.json`); if it is not ignored, add `.agents/workflow.local.json` to `.gitignore` or tell the user before finishing.
   - **Apply immediately for the rest of this session**:
     - **Claude Code**: pass the new profile's `claude` `model` and `effort` parameters on every subsequent `Agent` tool call (or `.agents/workflow.json`'s `agents` for `default`).
     - **Antigravity**: pass the new profile's `antigravity` `Model` parameter (`inherit`, `flash_lite`, `flash`, `pro`) on every subsequent `invoke_subagent` call (or `inherit` for `default`).
     - **OpenCode**: the plugin detects the change to `.agents/workflow.local.json` automatically and reloads agent models immediately for subsequent subagent calls.
   - Reply concisely confirming the active profile and its effective subagent models for the current harness.
4. **Create or edit a profile**:
   - Ask whether to save it globally (`~/.config/agent-workflow/profiles.json`, available in every repository) or in this repository (`.agents/workflow.json` under `profiles`).
   - Never use `"default"` as a profile name. Validate the model formats for each harness before writing.
   - Offer to switch to the new or updated profile right away.
