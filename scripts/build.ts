// Builds what installs run as they are, so no harness needs Bun or a build
// step on the user's side. Both outputs are gitignored on `main` and published
// on the `release` branch and version tags by `.github/workflows/release.yml`.
//
//   dist/         The Claude Code hooks and the OpenCode plugin, bundled into
//                 plain Node-compatible JavaScript.
//   antigravity/  The Antigravity plugin: the same skills and agents in
//                 Antigravity's format, its manifest, hooks and bundled hook.
//
// Usage: bun scripts/build.ts [root]

import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';

import { parseFrontmatter } from '../src/core/frontmatter.ts';

const root = process.argv[2] ?? '.';
const dist = join(root, 'dist');
const antigravity = join(root, 'antigravity');

async function bundle(entrypoints: string[], outdir: string) {
  const result = await Bun.build({
    entrypoints,
    outdir,
    target: 'node',
    format: 'esm',
    naming: '[name].js',
    root: '.',
  });

  if (!result.success) {
    for (const log of result.logs) {
      console.error(log);
    }

    process.exit(1);
  }
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

await bundle(['src/opencode/index.ts', 'scripts/claude-hook.ts'], dist);
// `index.js` is the OpenCode entry; give it a clearer name.
renameSync(join(dist, 'index.js'), join(dist, 'opencode.js'));

rmSync(antigravity, { recursive: true, force: true });
await bundle(['src/antigravity/hook.ts'], join(antigravity, 'scripts'));

// The manifest, from the Claude Code one.
const manifest = JSON.parse(readFileSync('.claude-plugin/plugin.json', 'utf8')) as Record<
  string,
  unknown
>;
const fields = [
  'name',
  'displayName',
  'version',
  'description',
  'author',
  'homepage',
  'repository',
  'license',
  'keywords',
];

writeFileSync(
  join(antigravity, 'plugin.json'),
  json({
    $schema: 'https://antigravity.google/schemas/v1/plugin.json',
    ...Object.fromEntries(
      fields.filter((key) => key in manifest).map((key) => [key, manifest[key]]),
    ),
  }),
);

writeFileSync(
  join(antigravity, 'hooks.json'),
  json({
    'agent-workflow': {
      SessionStart: [{ type: 'command', command: 'node ./scripts/hook.js session-start' }],
      PreToolUse: [
        {
          matcher: 'run_command',
          hooks: [{ type: 'command', command: 'node ./scripts/hook.js pre-tool-use' }],
        },
        {
          matcher: 'invoke_subagent',
          hooks: [{ type: 'command', command: 'node ./scripts/hook.js pre-tool-use' }],
        },
      ],
    },
  }),
);

// Skills: a file under the plugin root that a skill names is copied into the
// skill's `references/`, the folder Antigravity skills read their files from.
for (const entry of readdirSync('skills', { withFileTypes: true })) {
  if (!entry.isDirectory()) {
    continue;
  }

  const dir = join(antigravity, 'skills', entry.name);
  const copied = new Map<string, string>();
  const text = readFileSync(join('skills', entry.name, 'SKILL.md'), 'utf8').replaceAll(
    /\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]*[\w/-])/g,
    (_, path: string) => {
      const name = basename(path);

      if (copied.has(name) && copied.get(name) !== path) {
        throw new Error(`skills/${entry.name}: ${path} and ${copied.get(name)} share a name`);
      }

      copied.set(name, path);
      mkdirSync(join(dir, 'references'), { recursive: true });
      copyFileSync(path, join(dir, 'references', name));

      return `references/${name}`;
    },
  );

  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), text);
}

// Agents: Antigravity's frontmatter, with the Claude Code tools mapped to its
// own. An agent without edit and write tools is read-only, and none gets
// `invoke_subagent`, so subagents cannot start other agents. `Bash` leaves out
// `manage_task` on purpose: a command that outlasts its wait moves to the
// background and Antigravity wakes the agent with its output, so an agent
// never needs to check on it, and the workflow forbids polling.
const TOOLS: Record<string, string> = {
  Read: 'read_file',
  Grep: 'read_file',
  Glob: 'read_file',
  Edit: 'edit_file',
  Write: 'write_file',
  Bash: 'run_command',
};
// A Claude Code agent without `tools` has them all; in Antigravity it would get
// a small read-only set.
const ALL_TOOLS = ['read_file', 'edit_file', 'write_file', 'run_command', 'search_web'];

mkdirSync(join(antigravity, 'agents'));

for (const file of readdirSync('agents').filter((name) => name.endsWith('.md'))) {
  const { data, body } = parseFrontmatter(readFileSync(join('agents', file), 'utf8'));
  const tools = data.tools
    ? [
        ...new Set(
          data.tools.split(',').map((tool) => {
            const mapped = TOOLS[tool.trim()];

            if (!mapped) {
              throw new Error(`agents/${file}: no Antigravity tool for \`${tool.trim()}\``);
            }

            return mapped;
          }),
        ),
      ]
    : ALL_TOOLS;

  writeFileSync(
    join(antigravity, 'agents', file),
    [
      '---',
      `name: ${JSON.stringify(data.name ?? file.slice(0, -3))}`,
      `description: ${JSON.stringify(data.description ?? '')}`,
      'subagent: true',
      'mainAgent: false',
      `tools: [${tools.join(', ')}]`,
      '---',
      '',
      body.trim(),
      '',
    ].join('\n'),
  );
}
