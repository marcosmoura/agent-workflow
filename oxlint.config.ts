import { defineConfig } from 'oxlint';

export default defineConfig({
  categories: {
    correctness: 'error',
  },
  env: {
    es2024: true,
    node: true,
  },
  ignorePatterns: ['**/coverage/**', '**/dist/**', '**/node_modules/**'],
  jsPlugins: [{ name: '@stylistic', specifier: '@stylistic/eslint-plugin' }],
  plugins: ['eslint', 'typescript', 'import', 'oxc', 'unicorn', 'node', 'promise'],
  rules: {
    '@stylistic/padding-line-between-statements': [
      'error',
      {
        blankLine: 'always',
        prev: '*',
        next: ['if', 'for', 'while', 'do', 'switch', 'try', 'block'],
      },
      {
        blankLine: 'always',
        prev: ['if', 'for', 'while', 'do', 'switch', 'try', 'block'],
        next: '*',
      },
      { blankLine: 'always', prev: '*', next: 'return' },
      { blankLine: 'always', prev: ['const', 'let', 'var'], next: '*' },
      {
        blankLine: 'any',
        prev: ['const', 'let', 'var'],
        next: ['const', 'let', 'var'],
      },
    ],
    'eslint/curly': ['error', 'all'],
    'import/first': 'error',
    'import/no-cycle': 'error',
    'import/no-duplicates': 'error',
    'import/no-dynamic-require': 'error',
    'import/no-self-import': 'error',
    'no-console': ['warn', { allow: ['info', 'warn', 'error'] }],
    'typescript/consistent-type-imports': 'error',
  },
  overrides: [
    {
      // Claude Code reads a hook's reply from its stdout.
      files: ['scripts/claude-hook.ts'],
      rules: { 'no-console': 'off' },
    },
  ],
});
