// Bundles the plugin into plain Node-compatible JavaScript in `dist/`, so the
// Claude Code hooks and the OpenCode plugin run without Bun or a build step on
// the user's side. `dist/` is committed; a test checks that it is current.
//
// Usage: bun scripts/build.ts [outdir]

import { renameSync } from 'node:fs';

const outdir = process.argv[2] ?? 'dist';

const result = await Bun.build({
  entrypoints: ['src/opencode/index.ts', 'scripts/claude-hook.ts'],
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

// `index.js` is the OpenCode entry; give it a clearer name.
renameSync(`${outdir}/index.js`, `${outdir}/opencode.js`);
