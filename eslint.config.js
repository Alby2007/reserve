import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      '**/.vite/**',
      '**/.artifacts/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked.map((config) => ({
    ...config,
    files: ['**/*.{ts,tsx,mts,cts}'],
  })),
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: {
        project: [
          './packages/sim/tsconfig.json',
          './packages/game/tsconfig.json',
          './tsconfig.tools.json',
        ],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'no-undef': 'off',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['packages/sim/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'react',
                'react/*',
                'react-dom',
                'react-dom/*',
                'pixi.js',
                'pixi.js/*',
                '@reserve/game',
                '@reserve/game/*',
                '**/game',
                '**/game/**',
              ],
              message: 'The simulation core must not import rendering or UI packages.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        {
          name: 'Date',
          message: 'Simulation time must derive only from the world tick.',
        },
        {
          name: 'performance',
          message: 'The simulation core must not read wall-clock time.',
        },
        {
          name: 'setTimeout',
          message: 'The simulation core must not use timers.',
        },
        {
          name: 'setInterval',
          message: 'The simulation core must not use timers.',
        },
        {
          name: 'setImmediate',
          message: 'The simulation core must not use timers.',
        },
        {
          name: 'requestAnimationFrame',
          message: 'The simulation core must not use rendering timers.',
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'Use the seeded PRNG stored in the world instead.',
        },
        {
          object: 'globalThis',
          property: 'Date',
          message: 'Simulation time must derive only from the world tick.',
        },
        {
          object: 'globalThis',
          property: 'performance',
          message: 'The simulation core must not read wall-clock time.',
        },
      ],
    },
  },
  prettier,
);
