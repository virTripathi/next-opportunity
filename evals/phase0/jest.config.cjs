module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/ranking.test.cjs'],
  transform: {
    '^.+\\.ts$': [
      require.resolve('../../apps/api/node_modules/ts-jest'),
      {
        tsconfig: {
          ...require('../../apps/api/tsconfig.json').compilerOptions,
          isolatedModules: true,
        },
      },
    ],
  },
};
