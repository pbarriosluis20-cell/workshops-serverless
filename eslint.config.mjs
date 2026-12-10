import js from '@eslint/js';
import tseslint from 'typescript-eslint';
export default tseslint.config(
{ ignores: ['cdk.out/**', 'node_modules/**', 'frontend/**', '**/*.js', '**/*.d.ts'] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
{
    rules: {
        // Permite: const { PK, SK, ...resto } = item; (descartar campos a propósito)
        '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true, argsIgnorePattern: '^_' }],
        '@typescript-eslint/no-explicit-any': 'warn',
        },
    },
);