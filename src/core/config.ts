import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const CONFIG_PATH = '.agents/workflow.json';

export type GuardRule = { pattern: string; reason: string };

/** One command, or several run in order. */
export type Commands = string | string[];

/** One package's checks: commands with `{package}`, or a map from area to commands. */
export type PackageChecks = Commands | Record<string, Commands>;

export type WorkflowConfig = {
  mainBranch?: string;
  paths?: {
    docsIndex?: string;
    specs?: string;
    roadmap?: string;
    features?: string;
  };
  roadmap?: { enabled?: boolean; specKey?: string };
  sizing?: { simpleTaskTokens?: number };
  workers?: { maxParallel?: number };
  review?: { scope?: 'sub-spec' | 'branch' };
  agents?: Record<string, { model?: string; effort?: string }>;
  worktrees?: { dir?: string; setup?: string[] };
  checks?: {
    gate?: Commands;
    package?: PackageChecks;
    format?: string;
    docsOnly?: Commands;
    conditional?: { when: string; command: string }[];
  };
  commits?: {
    conventional?: boolean;
    specScope?: string;
  };
  guard?: { deny?: GuardRule[] };
};

export type LoadedConfig = { root: string; config: WorkflowConfig; error?: string };

/**
 * Walks up from `start` to the directory that holds the workflow config, and
 * stops at the repository root (the first directory with `.git`, a directory in
 * a checkout and a file in a worktree), so a nested repository never inherits
 * an outer one's settings.
 */
export function findConfigRoot(start: string): string | undefined {
  let dir = start;

  for (;;) {
    if (existsSync(join(dir, CONFIG_PATH))) {
      return dir;
    }

    if (existsSync(join(dir, '.git'))) {
      return undefined;
    }

    const parent = dirname(dir);

    if (parent === dir) {
      return undefined;
    }

    dir = parent;
  }
}

export function loadConfig(start: string): LoadedConfig | undefined {
  const root = findConfigRoot(start);

  if (!root) {
    return undefined;
  }

  try {
    const config: unknown = JSON.parse(readFileSync(join(root, CONFIG_PATH), 'utf8'));

    if (typeof config !== 'object' || config === null || Array.isArray(config)) {
      return { root, config: {}, error: 'the file must hold a JSON object' };
    }

    return { root, config: config as WorkflowConfig };
  } catch (error) {
    return { root, config: {}, error: error instanceof Error ? error.message : String(error) };
  }
}
