export type Frontmatter = Record<string, string>;

/** Splits a Markdown file into flat `key: value` frontmatter and its body. */
export function parseFrontmatter(text: string): { data: Frontmatter; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);

  if (!match) {
    return { data: {}, body: text };
  }

  const data: Frontmatter = {};

  for (const line of match[1]!.split(/\r?\n/)) {
    const pair = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);

    if (!pair) {
      continue;
    }

    let value = pair[2]!.trim();

    if (/^(['"]).*\1$/.test(value)) {
      value = value.slice(1, -1).replaceAll("''", "'");
    }

    data[pair[1]!] = value;
  }

  return { data, body: text.slice(match[0].length) };
}
