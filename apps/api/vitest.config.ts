import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 60000,
    globalSetup: ['./test/global-setup.ts'],
    env: {
      TZ: 'America/Sao_Paulo',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:5433/abastecimento_test',
      FOTOS_DIR: '/tmp/cbh-test-fotos',
      JOBS: 'false',
      LOG_LEVEL: 'silent',
    },
  },
});
