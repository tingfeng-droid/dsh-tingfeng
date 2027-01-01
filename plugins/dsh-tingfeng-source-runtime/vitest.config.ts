import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { defineConfig } from 'vitest/config'

// DSH Client packages ship browser loader chunks (window.__ModuleLoader__) in lib/;
// tests import their TypeScript source instead, as the root vitest config does.
// The source trees live at ../../node_modules in the workspace and stay behind the
// alias below. In the standalone artifact check (verify-plugin-artifacts) the
// package is installed from npm, whose tarball carries no src/ — there the alias
// must fall back to the shipped lib chunk, so the subpath loads at all.
function clientAlias(source: string, lib: string): string {
  const sourcePath = fileURLToPath(new URL(source, import.meta.url))
  return existsSync(sourcePath) ? sourcePath : fileURLToPath(new URL(lib, import.meta.url))
}

// DSH Client packages ship browser loader chunks (window.__ModuleLoader__) in lib/; tests
// import their TypeScript source instead, as the root vitest config does.
export default defineConfig({
  // DSH Client sources use the automatic JSX runtime, as the root vitest config does.
  esbuild: { jsx: 'automatic' },
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@deepseek-ai/dsh-client-ui-primitives/client': clientAlias('../../node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/index.ts', '../../node_modules/@deepseek-ai/dsh-client-ui-primitives/lib/client.js'),
      '@deepseek-ai/dsh-client-ui-slots/client': clientAlias('../../node_modules/@deepseek-ai/dsh-client-ui-slots/src/client/index.ts', '../../node_modules/@deepseek-ai/dsh-client-ui-slots/lib/client.js'),
    },
  },

  // The independent-package check runs these real Source/UI tests beside other
  // packages' suites. Keep a bounded timeout without making host scheduler
  // contention look like a functional failure.
  test: { testTimeout: 15_000, server: { deps: { inline: ['@deepseek-ai/dsh-client-ui-primitives', /dsh-tingfeng-source-/, /dsh-tingfeng-strategy-/, /dsh-tingfeng-provider-/] } } },
})
