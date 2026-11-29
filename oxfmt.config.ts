import { defineConfig } from 'oxfmt';

export default defineConfig({
  ignorePatterns: ['**/coverage/**', '**/dist/**', 'antigravity/**', 'bun.lock'],
  printWidth: 100,
  semi: true,
  singleQuote: true,
  sortImports: {
    groups: [
      ['type-builtin', 'value-builtin'],
      ['type-external', 'value-external'],
      ['type-internal', 'value-internal'],
      ['type-parent', 'value-parent'],
      ['type-sibling', 'value-sibling', 'type-index', 'value-index'],
      'unknown',
    ],
  },
  sortPackageJson: true,
  tabWidth: 2,
  trailingComma: 'all',
});
