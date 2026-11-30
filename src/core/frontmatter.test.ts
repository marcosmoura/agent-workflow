import { expect, test } from 'bun:test';

import { parseFrontmatter } from './frontmatter.ts';

test('parseFrontmatter reads flat keys and the body', () => {
  const { data, body } = parseFrontmatter(
    "---\nname: worker\ndescription: 'It''s here'\nmaxTurns: 200\n---\n\nBody\n",
  );

  expect(data).toEqual({ name: 'worker', description: "It's here", maxTurns: '200' });
  expect(body.trim()).toBe('Body');
});

test('parseFrontmatter returns the whole text without frontmatter', () => {
  expect(parseFrontmatter('Body')).toEqual({ data: {}, body: 'Body' });
});
