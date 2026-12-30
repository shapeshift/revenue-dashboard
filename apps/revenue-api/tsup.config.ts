import { defineConfig } from 'tsup'

export default defineConfig({
  entry: ['src/server.ts'],
  format: ['esm'],
  external: ['bun:sqlite'],
  target: 'node22',
  clean: true,
  sourcemap: true,
  splitting: false,
})
