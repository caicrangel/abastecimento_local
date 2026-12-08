import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts', 'src/seed-admin.ts', 'src/seed-demo.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  // o pacote compartilhado (TS puro) é embutido no bundle
  noExternal: ['@cbh/shared'],
  splitting: true,
});
