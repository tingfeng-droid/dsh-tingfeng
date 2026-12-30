import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// DSH Client packages ship browser loader chunks (window.__ModuleLoader__) in lib/; tests
// import their TypeScript source instead, as the root vitest config does.
export default defineConfig({
  // DSH Client sources use the automatic JSX runtime, as the root vitest config does.
  esbuild: { jsx: 'automatic' },
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@deepseek-ai/dsh-client-ui-primitives/client': fileURLToPath(new URL('../../node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/index.ts', import.meta.url)),
      '@deepseek-ai/dsh-client-ui-slots/client': fileURLToPath(new URL('../../node_modules/@deepseek-ai/dsh-client-ui-slots/src/client/index.ts', import.meta.url)),
    },
  },

  // Some real-SQLite identity/redaction suites run slower on Windows machines; keep a bounded
  // timeout as the sibling Source packages do.
  test: { testTimeout: 15_000, server: { deps: { inline: ['@deepseek-ai/dsh-client-ui-primitives', /dsh-tingfeng-source-/, /dsh-tingfeng-strategy-/, /dsh-tingfeng-provider-/] } } },
})
