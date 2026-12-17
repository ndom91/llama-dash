import { defineConfig } from 'vite'

// A Node worker has its own entry point, separate from TanStack Start's SSR bundle.
export default defineConfig({
  build: {
    ssr: 'src/server/admin/analytics-worker.ts',
    outDir: 'dist/analytics',
    target: 'node26',
  },
})
