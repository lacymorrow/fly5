import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import prettier from 'eslint-config-prettier';

// Flat config replaces .eslintrc because `next lint` is gone in Next 16 and
// eslint-config-next 16 only ships flat configs. Rule set is carried over from
// the old .eslintrc unchanged.
/** @type {import('eslint').Linter.Config[]} */
const config = [
  {
    ignores: ['node_modules/**', '.next/**', 'out/**', 'next-env.d.ts'],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
  prettier,
  {
    // next.config.js is CommonJS, so require() is correct there.
    files: ['*.js', '*.cjs'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    rules: {
      'react/require-default-props': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      'jsx-a11y/anchor-is-valid': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_' },
      ],
      // eslint-config-next 16 brings eslint-plugin-react-hooks v6, whose React
      // Compiler rules flag 5 pre-existing spots in this repo. Fixing them changes
      // component render/effect behaviour, which does not belong in a framework
      // bump (Rule 28), so they are warnings until LAC-9744 does them properly.
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
];

export default config;
