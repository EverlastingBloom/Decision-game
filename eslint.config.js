// @ts-check
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** Globals and properties banned in packages/core (determinism rules 2 and 5). */
const BANNED_MATH = [
  'random',
  'exp',
  'pow',
  'log',
  'log2',
  'log10',
  'log1p',
  'expm1',
  'sin',
  'cos',
  'tan',
  'sinh',
  'cosh',
  'tanh',
  'asin',
  'acos',
  'atan',
  'atan2',
  'cbrt',
  'hypot',
];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      // The pseudo-locale test build (D-126).
      'packages/client/dist-pseudo/**',
      // The crash-test build and the archived content of releases (D-142).
      'packages/client/dist-crashtest/**',
      'archive/**',
      'docs/**',
      'packages/client/playwright-report/**',
      'packages/client/test-results/**',
      'packages/client/src-tauri/target/**',
      'packages/client/src-tauri/gen/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-non-null-assertion': 'error',
      'no-console': 'off',
    },
  },
  // ------------------------------------------------------------------ core: pure + deterministic
  {
    files: ['packages/core/src/**/*.ts'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'Date', message: 'core has no wall clock: use the tick counter.' },
        { name: 'performance', message: 'core has no wall clock.' },
        { name: 'crypto', message: 'use named RNG streams (core/rng).' },
        { name: 'window', message: 'core has no DOM.' },
        { name: 'document', message: 'core has no DOM.' },
        { name: 'process', message: 'core has no I/O.' },
        { name: 'require', message: 'core has no I/O.' },
        { name: 'structuredClone', message: 'use cloneJson (also asserts JSON-ness).' },
      ],
      'no-restricted-properties': [
        'error',
        ...BANNED_MATH.map((property) => ({
          object: 'Math',
          property,
          message:
            property === 'random'
              ? 'use named RNG streams (core/rng).'
              : 'platform-variant math: use core/math helpers.',
        })),
        { object: 'Date', property: 'now', message: 'core has no wall clock.' },
        { object: 'performance', property: 'now', message: 'core has no wall clock.' },
        { object: 'crypto', property: 'getRandomValues', message: 'use named RNG streams.' },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: "NewExpression[callee.name='Date']", message: 'core has no wall clock.' },
      ],
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@mandate/content/schema',
              allowTypeImports: true,
              message: 'core may import only TYPES from content/schema.',
            },
            { name: '@mandate/content/loader', message: 'core must not do I/O or load content.' },
            {
              name: '@mandate/content/bundle.json',
              message: 'content is injected via createEngine(content).',
            },
          ],
          patterns: [
            {
              group: [
                '@mandate/client',
                '@mandate/client/*',
                '@mandate/cli',
                '@mandate/cli/*',
                '@mandate/testkit',
                '@mandate/testkit/*',
              ],
              message: 'core must not depend on client, cli, or testkit.',
            },
            {
              group: ['node:*', 'fs', 'path', 'os', 'child_process'],
              message: 'core does no I/O.',
            },
            { group: ['pixi.js', 'preact', 'preact/*'], message: 'core has no rendering.' },
          ],
        },
      ],
    },
  },
  // ------------------------------------------------------------------ client: FoggedView only
  {
    files: ['packages/client/src/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@mandate/core',
              importNames: ['WorldState', 'generateWorld', 'validateState', 'assertValidState'],
              message:
                'The client reads FoggedView, never WorldState (section 3). Debug overlay lives behind a build flag.',
            },
            {
              name: '@mandate/content/loader',
              message: 'the client loads the compiled bundle, not YAML.',
            },
          ],
          patterns: [
            {
              group: ['@mandate/core/*', '**/core/src/**'],
              message: 'only the public @mandate/core API is allowed in the client.',
            },
          ],
        },
      ],
    },
  },
  // ------------------------------------------------------------------ tests may use node + Math
  {
    files: ['packages/*/test/**/*.ts', 'packages/client/e2e/**/*.ts'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
);
