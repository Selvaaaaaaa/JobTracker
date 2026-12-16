import ts from 'typescript-eslint'
import js from '@eslint/js'
export default ts.config(
  {
    ignores: [
      '.github/modernize/**',
      '**/dist/**',
      '.tools/**',
      '**/node_modules/**',
      'test-results/**',
      'playwright-report/**',
      'coverage/**',
    ],
  },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ['client/public/theme.js'],
    languageOptions: {
      globals: {
        window: 'readonly',
        document: 'readonly',
        localStorage: 'readonly',
        matchMedia: 'readonly',
      },
    },
  },
)
