// OpenCode server plugin. It registers the same agents and skills that Claude
// Code loads from `agents/` and `skills/`, gives the `build` agent the lead
// brief, and applies the worker shell guard.
//
// Only types are imported from `@opencode/plugin`, so the plugin loads without
// installing its dependencies. Bun bundles it into `dist/opencode.js`.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Plugin } from '@opencode/plugin';

import { loadConfig, LOCAL_CONFIG_PATH } from '../core/config.ts';
import { parseFrontmatter } from '../core/frontmatter.ts';
import { guardWorkerCommand, isWorker } from '../core/guard.ts';
import { leadBrief } from '../core/lead.ts';
import {
  DEFAULT_PROFILE,
  parseOpenCodeModel,
  resolveProfile,
  type ParsedOpenCodeModel,
  type ResolvedProfile,
} from '../core/profiles.ts';

type Options = {
  /** Let the lead start only the workflow's subagents and those in `subagents`. */
  restrictLead?: boolean;
  /** The repository's own subagents the lead may also start under `restrictLead`. */
  subagents?: string[];
  /** The lead agent. Defaults to `build`. */
  lead?: string;
};

/** The plugin's root: the nearest folder above this file that holds `.claude-plugin`. */
function findRoot(start: string): string {
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.claude-plugin'))) {
      return dir;
    }

    if (dirname(dir) === dir) {
      return start;
    }
  }
}

const ROOT = findRoot(dirname(fileURLToPath(import.meta.url)));
const READ_ONLY = new Set(['spec-reviewer', 'reviewer', 'explorer']);
const SHELL_TOOLS = new Set(['bash', 'shell']);

const expand = (text: string) => text.replaceAll('${CLAUDE_PLUGIN_ROOT}', ROOT);

type Instructions = string | { selected: string; unselected: string } | undefined;

/** Adds `text` before or after an agent's instructions, in their string or `{ selected }` form. */
function withText(current: Instructions, text: string, at: 'start' | 'end'): Instructions {
  if (typeof current === 'object') {
    return { ...current, selected: withText(current.selected, text, at) as string };
  }

  if (!current) {
    return text;
  }

  return at === 'start' ? `${text}\n\n${current}` : `${current}\n\n${text}`;
}

function readAgents() {
  const dir = join(ROOT, 'agents');

  return readdirSync(dir)
    .filter((file) => file.endsWith('.md'))
    .map((file) => {
      const { data, body } = parseFrontmatter(readFileSync(join(dir, file), 'utf8'));

      return { id: data.name ?? file.slice(0, -3), data, body: expand(body).trim() };
    });
}

function readSkills() {
  const dir = join(ROOT, 'skills');

  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const path = join(dir, entry.name, 'SKILL.md');
      const { data, body } = parseFrontmatter(readFileSync(path, 'utf8'));

      return {
        id: entry.name,
        name: data.name ?? entry.name,
        description: data.description,
        path,
        content: expand(body).trim(),
      };
    });
}

function profileSignature(resolved: ResolvedProfile): string {
  return JSON.stringify({
    active: resolved.active,
    opencode: resolved.opencode,
    error: resolved.error,
  });
}

function sameModel(a: ParsedOpenCodeModel | undefined, b: ParsedOpenCodeModel): boolean {
  return a?.providerID === b.providerID && a.id === b.id && a.variant === b.variant;
}

export default {
  id: 'agent-workflow',
  async setup(ctx) {
    const options = (ctx.options ?? {}) as Options;
    const lead = options.lead ?? 'build';
    const loaded = loadConfig(ctx.location.directory);
    const agents = readAgents();
    const skills = readSkills();
    const readState = () => {
      const current = loadConfig(ctx.location.directory);
      const resolved = resolveProfile(current?.root, current?.config);

      return { current, resolved };
    };
    let lastSignature = profileSignature(readState().resolved);

    // Reloads agent models when the active profile changed since the last reload.
    const syncProfile = async (): Promise<boolean> => {
      const nextSignature = profileSignature(readState().resolved);

      if (nextSignature === lastSignature) {
        return false;
      }

      await ctx.agent.reload();
      lastSignature = nextSignature;

      return true;
    };

    // Reading the agent rebuilds the registry, so this reflects the latest reload.
    const agentModel = async (agentID: string) => {
      const { data } = await ctx.agent.get({ agentID: agentID as never });

      return data.model as ParsedOpenCodeModel | undefined;
    };

    // A session keeps the model it was created or last switched with, so moving
    // an agent to another profile's model does not reach its existing sessions.
    const syncSession = async (sessionID: string, model: ParsedOpenCodeModel | undefined) => {
      if (!model) {
        return;
      }

      const session = await ctx.session.get({ sessionID: sessionID as never });

      if (!sameModel(session.model as ParsedOpenCodeModel | undefined, model)) {
        await ctx.session.switchModel({ sessionID: sessionID as never, model: model as never });
      }
    };

    await ctx.agent.transform((editor) => {
      const { current, resolved } = readState();

      lastSignature = profileSignature(resolved);

      for (const agent of agents) {
        editor.update(agent.id, (info) => {
          info.mode = 'subagent';

          if (agent.data.description) {
            info.description = agent.data.description;
          }

          if (agent.data.maxTurns && info.steps === undefined) {
            info.steps = Number(agent.data.maxTurns);
          }

          // Instructions the user configured for the agent come after its role.
          info.instructions = withText(info.instructions, agent.body, 'start');
        });
      }

      for (const [agentId, settings] of Object.entries(resolved.opencode)) {
        if (typeof settings?.model !== 'string' || !editor.get(agentId)) {
          continue;
        }

        const parsed = parseOpenCodeModel(settings.model);

        if (!parsed) {
          continue;
        }

        editor.update(agentId, (info) => {
          // The editor takes plain values; the branded types only exist for type checking.
          info.model = parsed as typeof info.model;
        });
      }

      if (editor.get(lead)) {
        editor.update(lead, (info) => {
          info.instructions = withText(info.instructions, leadBrief('opencode', current), 'end');
        });
      }
    });

    await ctx.skill.transform((editor) => {
      for (const skill of skills) {
        // The editor takes plain values; the branded types only exist for type checking.
        editor.add(skill as Parameters<typeof editor.add>[0]);
      }
    });

    await ctx.command.transform((editor) => {
      editor.add({
        name: 'profile',
        description: 'View or switch agent-workflow model profiles',
        execute: async (input) => {
          const arg = input.prompt.text.trim();
          const { current, resolved } = readState();
          const isValidTarget =
            arg === DEFAULT_PROFILE || (arg.length > 0 && Object.hasOwn(resolved.profiles, arg));

          if (isValidTarget && current?.root) {
            const localPath = join(current.root, LOCAL_CONFIG_PATH);

            mkdirSync(dirname(localPath), { recursive: true });
            writeFileSync(localPath, `${JSON.stringify({ profile: arg }, null, 2)}\n`);
            await ctx.agent.reload();
            lastSignature = profileSignature(readState().resolved);

            try {
              await syncSession(input.sessionID, await agentModel(lead));
            } catch {
              // Keep the profile switch even if the active session cannot switch models.
            }

            await ctx.session.synthetic({
              sessionID: input.sessionID,
              text: `Switched model profile to \`${arg}\`.`,
              resume: false,
            });

            return;
          }

          await ctx.session.prompt({
            sessionID: input.sessionID,
            text: arg ? `/profile ${arg}` : '/profile',
            skills: [{ id: 'profile' as never }],
            delivery: input.delivery,
          });
        },
      });
    });

    // Configured permissions, including global ones, are applied after an
    // agent's own rules, so a plugin rule could be overridden by a broad
    // `allow`. The evaluate hook runs after every rule instead.
    const workflowAgents = new Set(agents.map((agent) => agent.id));

    await ctx.permission.hook('evaluate', (event) => {
      if (event.effect === 'deny' || !event.agent) {
        return;
      }

      const deny = (message: string) => {
        event.effect = 'deny';
        event.message = `agent-workflow: ${message}`;
      };

      if (workflowAgents.has(event.agent)) {
        if (event.action === 'subagent') {
          deny('subagents never start other agents. Report back to the lead.');
        } else if (READ_ONLY.has(event.agent) && event.action === 'edit') {
          deny(`${event.agent} is read-only.`);
        }

        return;
      }

      if (event.agent === lead && options.restrictLead && loaded && event.action === 'subagent') {
        const allowed = new Set(Array.isArray(options.subagents) ? options.subagents : []);
        const other = event.resources.find(
          (resource) => !workflowAgents.has(resource) && !allowed.has(resource),
        );

        if (other) {
          deny(`the lead starts only the workflow's subagents, not \`${other}\`.`);
        }
      }
    });

    await ctx.tool.hook('execute.before', (event) => {
      if (!loaded || !SHELL_TOOLS.has(event.tool) || !isWorker(event.agent)) {
        return;
      }

      const input = (event.input ?? {}) as {
        command?: string;
        background?: boolean;
        pty?: boolean;
        wait?: boolean;
      };
      const background = input.background === true || input.pty === true;
      let reason: string | undefined;

      try {
        reason = guardWorkerCommand(input.command ?? '', background, loaded.config);
      } catch {
        // A guard that cannot read the settings must not block every command.
        return;
      }

      if (reason) {
        throw new Error(`agent-workflow guard: ${reason}`);
      }

      // A shell tool that moves long commands to the background unless told to
      // wait would push the worker into polling; make it wait.
      // The input schema is JSON Schema (`properties`) or an Effect struct (`fields`).
      const schema = event.info?.input as
        | { properties?: Record<string, unknown>; fields?: Record<string, unknown> }
        | undefined;
      const fields = schema?.properties ?? schema?.fields;

      if (fields && 'wait' in fields && input.wait !== true) {
        event.input = { ...input, wait: true };
      }
    });

    // Before the lead starts or resumes a subagent, pick up a profile changed
    // outside a tool call and move a resumed subagent's session to the agent's
    // current model (or the lead's, when the agent has none).
    await ctx.tool.hook('execute.before', async (event) => {
      if (event.tool !== 'subagent') {
        return;
      }

      const input = (event.input ?? {}) as { agent?: string; sessionID?: string; model?: string };

      try {
        await syncProfile();

        if (!input.sessionID || input.model) {
          return;
        }

        const child = await ctx.session.get({ sessionID: input.sessionID as never });
        const agentID = child.agent ?? input.agent;
        const model =
          (agentID ? await agentModel(agentID) : undefined) ??
          ((await ctx.session.get({ sessionID: event.sessionID })).model as
            | ParsedOpenCodeModel
            | undefined);

        await syncSession(input.sessionID, model);
      } catch {
        // Never block a subagent call over a profile sync.
      }
    });

    // Reload agent models immediately when a tool call switches the active
    // profile, and move the calling session to its agent's new model.
    await ctx.tool.hook('execute.after', async (event) => {
      try {
        if (await syncProfile()) {
          await syncSession(event.sessionID, await agentModel(event.agent));
        }
      } catch {
        // Never disrupt a tool call if profile files are mid-edit.
      }
    });
  },
} satisfies Plugin.Plugin;
