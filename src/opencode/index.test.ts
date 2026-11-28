import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { parseFrontmatter } from '../core/frontmatter.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));

// The plugin registers every file in `agents/` and `skills/` by its name.
test('every agent and skill has a matching name and a description', () => {
  for (const file of readdirSync(`${root}agents`)) {
    const { data } = parseFrontmatter(readFileSync(`${root}agents/${file}`, 'utf8'));

    expect(data.name).toBe(file.replace(/\.md$/, ''));
    expect(data.description).toBeTruthy();
  }

  for (const dir of readdirSync(`${root}skills`)) {
    const { data } = parseFrontmatter(readFileSync(`${root}skills/${dir}/SKILL.md`, 'utf8'));

    expect(data.name).toBe(dir);
    expect(data.description).toBeTruthy();
  }
});
