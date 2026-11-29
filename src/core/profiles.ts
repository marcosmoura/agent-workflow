import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import {
  LOCAL_CONFIG_PATH,
  type AntigravityAgentModel,
  type AntigravityModel,
  type ClaudeAgentModel,
  type LocalConfig,
  type ModelProfile,
  type OpenCodeAgentModel,
  type WorkflowConfig,
} from './config.ts';

export const DEFAULT_PROFILE = 'default';

export type ParsedOpenCodeModel = {
  providerID: string;
  id: string;
  variant?: string;
};

export type GlobalProfilesFile = {
  profile?: string;
  profiles?: Record<string, ModelProfile>;
};

export type ResolvedProfile = {
  /** Active profile name, or `'default'` when using base settings/defaults. */
  active: string;
  /** All available named profiles (merged global + repository). */
  profiles: Record<string, ModelProfile>;
  /** Effective Claude Code subagent model/effort settings. */
  claude: Record<string, ClaudeAgentModel>;
  /** Effective OpenCode subagent model settings. */
  opencode: Record<string, OpenCodeAgentModel>;
  /** Effective Antigravity subagent model settings. */
  antigravity: Record<string, AntigravityAgentModel>;
  /** Validation or read error, if any. */
  error?: string;
};

const OPENCODE_MODEL_REF = /^([^/\s#]+)\/([^\s#]+)(?:#([^\s#]+))?$/;
const ANTIGRAVITY_MODELS = new Set<string>(['inherit', 'flash_lite', 'flash', 'pro']);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function globalProfilesPath(home = homedir()): string {
  return join(home, '.config', 'agent-workflow', 'profiles.json');
}

/**
 * Parses an OpenCode model reference (`provider/model` or `provider/model#variant`).
 * Returns `undefined` when the format is invalid.
 */
export function parseOpenCodeModel(ref: string): ParsedOpenCodeModel | undefined {
  const match = OPENCODE_MODEL_REF.exec(ref.trim());

  if (!match) {
    return undefined;
  }

  const [, providerID, id, variant] = match;

  if (!providerID || !id) {
    return undefined;
  }

  return variant ? { providerID, id, variant } : { providerID, id };
}

export function isAntigravityModel(value: unknown): value is AntigravityModel {
  return typeof value === 'string' && ANTIGRAVITY_MODELS.has(value);
}

function mergeHarnessMap<T extends Record<string, unknown>>(
  base: Record<string, T> | undefined,
  override: Record<string, T> | undefined,
): Record<string, T> | undefined {
  const safeBase = isObject(base) ? base : undefined;
  const safeOverride = isObject(override) ? override : undefined;

  if (!safeBase && !safeOverride) {
    return undefined;
  }

  const merged: Record<string, T> = {};

  for (const [agent, entry] of Object.entries(safeBase ?? {})) {
    if (isObject(entry)) {
      merged[agent] = { ...entry } as T;
    }
  }

  for (const [agent, entry] of Object.entries(safeOverride ?? {})) {
    if (isObject(entry)) {
      merged[agent] = { ...merged[agent], ...entry } as T;
    }
  }

  return merged;
}

/**
 * Merges repository profiles over global profiles. Names are the union (global
 * order first); a repository profile with the same name overrides `description`
 * and merges each harness (`claude`, `opencode`, `antigravity`) by agent name,
 * then by field inside each agent.
 */
export function mergeProfiles(
  globalProfiles: Record<string, ModelProfile> | undefined,
  repoProfiles: Record<string, ModelProfile> | undefined,
): Record<string, ModelProfile> {
  const merged: Record<string, ModelProfile> = {};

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
      ...(typeof base.description === 'string' ? { description: base.description } : {}),
      ...(typeof repo.description === 'string' ? { description: repo.description } : {}),
      ...(claude ? { claude } : {}),
      ...(opencode ? { opencode } : {}),
      ...(antigravity ? { antigravity } : {}),
    };
  }

  return merged;
}

function readJsonObject(path: string): { data?: Record<string, unknown>; error?: string } {
  if (!existsSync(path)) {
    return {};
  }

  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));

    if (!isObject(parsed)) {
      return { error: `${path}: expected a JSON object` };
    }

    return { data: parsed };
  } catch (error) {
    return {
      error: `${path}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export function loadLocalConfig(root: string): { config: LocalConfig; error?: string } {
  const { data, error } = readJsonObject(join(root, LOCAL_CONFIG_PATH));

  if (error) {
    return { config: {}, error };
  }

  if (!data) {
    return { config: {} };
  }

  if (data.profile !== undefined && typeof data.profile !== 'string') {
    return {
      config: {},
      error: `${LOCAL_CONFIG_PATH}: "profile" must be a string`,
    };
  }

  return { config: typeof data.profile === 'string' ? { profile: data.profile } : {} };
}

export function loadGlobalProfiles(home = homedir()): {
  file: GlobalProfilesFile;
  error?: string;
} {
  const path = globalProfilesPath(home);
  const { data, error } = readJsonObject(path);

  if (error) {
    return { file: {}, error };
  }

  if (!data) {
    return { file: {} };
  }

  if (data.profile !== undefined && typeof data.profile !== 'string') {
    return { file: {}, error: `${path}: "profile" must be a string` };
  }

  if (data.profiles !== undefined && !isObject(data.profiles)) {
    return { file: {}, error: `${path}: "profiles" must be an object` };
  }

  const profiles = (data.profiles ?? {}) as Record<string, ModelProfile>;

  if (Object.hasOwn(profiles, DEFAULT_PROFILE)) {
    return {
      file: {},
      error: `${path}: profile name "${DEFAULT_PROFILE}" is reserved`,
    };
  }

  return {
    file: {
      ...(typeof data.profile === 'string' ? { profile: data.profile } : {}),
      ...(data.profiles ? { profiles } : {}),
    },
  };
}

/**
 * Resolves the active model profile and effective agent model mappings across
 * `.agents/workflow.local.json`, `.agents/workflow.json`, and
 * `~/.config/agent-workflow/profiles.json`.
 */
export function resolveProfile(
  root: string | undefined,
  config: WorkflowConfig | undefined,
  options: { home?: string } = {},
): ResolvedProfile {
  const errors: string[] = [];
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

  const sanitizedRepo = repoProfiles
    ? Object.fromEntries(Object.entries(repoProfiles).filter(([name]) => name !== DEFAULT_PROFILE))
    : undefined;
  const profiles = mergeProfiles(globalResult.file.profiles, sanitizedRepo);

  const requested =
    localResult.config.profile ??
    (typeof config?.profile === 'string' ? config.profile : undefined) ??
    globalResult.file.profile ??
    DEFAULT_PROFILE;

  const baseClaude = isObject(config?.agents) ? config.agents : {};

  if (requested === DEFAULT_PROFILE) {
    return {
      active: DEFAULT_PROFILE,
      profiles,
      claude: baseClaude,
      opencode: {},
      antigravity: {},
      ...(errors.length ? { error: errors.join('; ') } : {}),
    };
  }

  const selected = profiles[requested];

  if (!selected) {
    const available = [DEFAULT_PROFILE, ...Object.keys(profiles)].join(', ');

    errors.push(`unknown profile "${requested}" (available: ${available})`);

    return {
      active: DEFAULT_PROFILE,
      profiles,
      claude: baseClaude,
      opencode: {},
      antigravity: {},
      error: errors.join('; '),
    };
  }

  const selectedClaude = isObject(selected.claude) ? selected.claude : undefined;
  const claude: Record<string, ClaudeAgentModel> = { ...baseClaude };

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
    ...(errors.length ? { error: errors.join('; ') } : {}),
  };
}
