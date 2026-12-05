// Lint the packed Starter without weakening checks for independently published
// plugins. The Starter embeds sibling manifests as data for install.sh; Node
// ignores their exports fields there, while the same fields are required when
// each sibling is packed as its own root package.
import { readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { publint } from 'publint'
import { formatMessage } from 'publint/utils'

const root = resolve(fileURLToPath(new URL('../', import.meta.url)))
const names = new Set((await readdir(join(root, 'plugins')))
  .filter(name => name.startsWith('dsh-tingfeng-'))
  .map(name => `./plugins/${name}/package.json`))
const { messages, pkg } = await publint({ pkgDir: root, pack: 'npm', strict: true })
const expected = messages.filter(message => message.code === 'NESTED_PACKAGE_JSON_FIELD_IGNORED'
  && message.args.field === 'exports' && names.has(message.args.filePath))
const failures = messages.filter(message => !expected.includes(message))
if (expected.length !== names.size) {
  console.error(`Expected one nested-manifest notice for each of ${names.size} embedded plugins, saw ${expected.length}.`)
  process.exit(1)
}
if (failures.length > 0) {
  for (const message of failures) console.error(formatMessage(message, pkg))
  process.exit(1)
}
console.log(`Verified Starter packaging; ignored only ${expected.length} expected embedded-manifest notices.`)
