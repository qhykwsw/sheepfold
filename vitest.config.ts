import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          // private/ 是仓库外的私有部分，检出了才有
          include: ['{apps,packages}/*/test/**/*.test.ts', 'private/test/**/*.test.ts'],
          exclude: ['**/*.int.test.ts', '**/node_modules/**'],
        },
      },
      {
        // 集成测试共用真实的 Postgres，串行执行避免互相干扰
        test: {
          name: 'integration',
          include: ['{apps,packages}/*/test/**/*.int.test.ts'],
          exclude: ['**/node_modules/**'],
          fileParallelism: false,
        },
      },
    ],
  },
});
