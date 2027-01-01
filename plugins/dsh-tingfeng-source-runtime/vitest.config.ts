import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { configDefaults, defineConfig } from 'vitest/config'

// DSH Client packages ship browser loader chunks (window.__ModuleLoader__) in lib/;
// tests import their TypeScript source instead, as the root vitest config does.
// The source trees live at ../../node_modules in the workspace and stay behind the
// alias below. In the standalone artifact check (verify-plugin-artifacts) the
// package is installed from npm, whose tarball carries no src/ — there the alias
// must fall back to the shipped lib chunk, so the subpath loads at all.
function clientAlias(source: string, lib: string): string {
  const workspaceSource = fileURLToPath(new URL(source, import.meta.url))
  if (existsSync(workspaceSource)) return workspaceSource
  // The artifact check installs dependencies beside this package (its own
  // node_modules), while the workspace hoists them two levels up.
  for (const libBase of ['../../node_modules/', './node_modules/']) {
    const libPath = fileURLToPath(new URL(libBase + lib.replace(/^(\.\.\/)+node_modules\//u, ''), import.meta.url))
    if (existsSync(libPath)) return libPath
  }
  return workspaceSource
}

// DSH Client packages ship browser loader chunks (window.__ModuleLoader__) in lib/; tests
// import their TypeScript source instead, as the root vitest config does.
// Tell the browser-UI specs whether the primitives SOURCE tree is available (the
// workspace hoists it two levels up; the artifact env only ships the browser chunk,
// which Node cannot execute), so they can skip instead of failing to mock.
process.env.MNEMON_CLIENT_SRC_ALIAS = existsSync(fileURLToPath(new URL('../../node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/index.ts', import.meta.url))) ? '1' : ''

const clientUiSpecs = process.env.MNEMON_CLIENT_SRC_ALIAS === '1'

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
  test: {
    exclude: [...configDefaults.exclude, ...(clientUiSpecs ? [] : ['tests/client.spec.tsx', 'tests/*-page.spec.tsx', 'tests/settings.spec.tsx'])], testTimeout: 15_000, server: { deps: { inline: ['@deepseek-ai/dsh-client-ui-primitives', /dsh-tingfeng-source-/, /dsh-tingfeng-strategy-/, /dsh-tingfeng-provider-/] } } },
})
