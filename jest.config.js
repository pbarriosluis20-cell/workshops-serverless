module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/test'],
  testMatch: ['**/*.test.ts'],
  transform: {
    '^.+\\.tsx?$': ['@swc/jest'],
  },
  setupFilesAfterEnv: ['aws-cdk-lib/testhelpers/jest-autoclean'],
  setupFiles: ['<rootDir>/test/setup-env.ts'],
  testTimeout: 60000, // los tests de infraestructura empaquetan Lambdas con esbuild
};
