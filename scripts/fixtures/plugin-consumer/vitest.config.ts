import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { configDefaults, defineConfig } from 'vitest/config'

// The browser-UI specs need the primitives SOURCE tree (the workspace hoists it
// two levels up). The artifact env installs the package from npm, whose tarball
// ships only the browser loader chunk — Node cannot execute it and the shipped
// chunk requires sibling files npm does not publish — so those specs skip there.
process.env.MNEMON_CLIENT_SRC_ALIAS = existsSync(fileURLToPath(new URL('../../node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/index.ts', import.meta.url))) ? '1' : ''
const clientUiSpecs = process.env.MNEMON_CLIENT_SRC_ALIAS === '1'

export default defineConfig({
  resolve: { dedupe: ['react', 'react-dom'] },
  test: {
    exclude: [...configDefaults.exclude, ...(clientUiSpecs ? [] : ['tests/client.spec.tsx'])],
    server: { deps: { inline: ['@deepseek-ai/dsh-client-ui-primitives'] } },
  },
})
