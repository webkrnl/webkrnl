import eslint from '@eslint/js';
import importPlugin from 'eslint-plugin-import-x';
import tseslint from 'typescript-eslint';

// The conventions of the packages.
// I/O globals are allowed only in I/O files. `crypto` and `performance` are not
// in the list: random ids and clock reads cause no effect outside the process.
const IO_GLOBALS = [
  'setTimeout',
  'setInterval',
  'clearTimeout',
  'clearInterval',
  'queueMicrotask',
  'requestAnimationFrame',
  'requestIdleCallback',
  'fetch',
  'navigator',
  'indexedDB',
  'caches',
  'localStorage',
  'sessionStorage',
  'Worker',
  'SharedWorker',
  'WebSocket',
  'BroadcastChannel',
  'EventSource',
  'XMLHttpRequest',
  'window',
  'document',
  'location',
  'history',
  'open',
  'close',
  'addEventListener',
  'removeEventListener',
  'postMessage',
  'importScripts',
];
const IO_MESSAGE = 'I/O belongs in an I/O file (`*.io.ts`).';
const IO_FILES = ['packages/*/src/**/*.io.ts'];
// Files that must stay whole :
// `renderHubPage` writes the source of `hubMain` into the hub page, and the
// conformance kit is a separate entry point for server teams.
const IO_EXCEPTIONS = [
  'packages/transport/src/hub/page/page.ts',
  'packages/transport/src/realtime/conformance/conformance.ts',
];
const STRUCTURE_BANS = [
  { selector: 'TSEnumDeclaration', message: 'Use an `as const` tuple in *.const.ts.' },
  { selector: 'ExportDefaultDeclaration', message: 'No default exports in packages.' },
  {
    selector: "ExportNamedDeclaration > VariableDeclaration[kind='let']",
    message: 'Do not export `let`. Export a getter and a setter.',
  },
];
const EXPORT_ALL_BAN = {
  selector: 'ExportAllDeclaration',
  message:
    'Use named re-exports. `export *` is allowed only in the root barrel and one level below src.',
};

export default tseslint.config(
  // Global ignores
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      'pnpm-lock.yaml',
      '.examples/**',
      '.claude/**',
      'packages/create/templates/**',
      'docs-site/**',
    ],
  },
  // Base configuration for JS and TS files
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.js'],
    plugins: {
      'import-x': importPlugin,
    },
    rules: {
      // Style rules that follow Standard JS
      quotes: ['error', 'single', { avoidEscape: true }],
      semi: ['error', 'always'],
      'no-trailing-spaces': 'error',
      'eol-last': ['error', 'always'],
      // Prettier owns indentation. ESLint's indent rule disagrees with it on
      // ternaries.

      // Strict TypeScript code quality rules
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' },
      ],
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        {
          prefer: 'type-imports',
          fixStyle: 'separate-type-imports',
        },
      ],

      // One import statement for each module.
      'import-x/no-duplicates': 'error',

      // Enforce strict import ordering
      'import-x/order': [
        'error',
        {
          groups: ['builtin', 'external', 'internal', 'parent', 'sibling', 'index'],
          'newlines-between': 'always',
          alphabetize: { order: 'asc', caseInsensitive: true },
        },
      ],
    },
  },
  {
    files: ['packages/*/src/**/*.ts'],
    ignores: [...IO_FILES, ...IO_EXCEPTIONS],
    rules: {
      'no-restricted-globals': [
        'error',
        ...IO_GLOBALS.map((name) => ({ name, message: IO_MESSAGE })),
      ],
      // Node built-ins, JSON and resource files are I/O too. Path and URL math is not.
      // A type-only import has no effect at run time, so it is allowed.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: '^node:(?!(path|url)$)', message: IO_MESSAGE, allowTypeImports: true },
            {
              regex: '^(fs|fs/promises|child_process|os|net|http|https|worker_threads)$',
              message: IO_MESSAGE,
              allowTypeImports: true,
            },
            { group: ['**/resources/**', '*.json', '**/*.json'], message: IO_MESSAGE },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        ...['globalThis', 'self', 'window'].map((object) => ({ object, message: IO_MESSAGE })),
      ],
    },
  },
  {
    files: ['packages/*/src/**/*.ts'],
    rules: { 'no-restricted-syntax': ['error', ...STRUCTURE_BANS, EXPORT_ALL_BAN] },
  },
  {
    files: ['packages/*/src/index.ts', 'packages/*/src/*/index.ts'],
    rules: { 'no-restricted-syntax': ['error', ...STRUCTURE_BANS] },
  },
  {
    // The handlers of the sign-in run in the browser.
    files: ['tools/docs-site/sign-in.js'],
    languageOptions: { globals: { fetch: 'readonly', location: 'readonly' } },
  },
);
