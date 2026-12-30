import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, it } from 'vitest'
import type { ToolExecutionInput } from '@deepseek-ai/dsh-tools'
import * as scoped from './fixtures/scoped-extension.ts'
import * as light from './fixtures/light-context-extension.ts'
import * as capture from './fixtures/capture-extension.ts'
import type { HostAgent, HostContextShape } from '../src/host/dsh.ts'
import { isDsh021, executeTool, loadTools, loadWorkingDirectory } from './helpers/installed-dsh.ts'
import { MnemonLifecycle } from '../src/host/lifecycle.ts'
import { MnemonSubagentCoordinator } from '../src/host/subagent.ts'
import { registerTools } from '../src/host/tools.ts'
import { compositionFixture } from './fixtures/composition.ts'

// Published-package matrix: DSH loads through its package exports only, with no
// aliases, source overlay or DSH edits. MNEMON_TEAM_TEST_PROFILE points it at
// another installation instead of the pinned development host.
const profile = process.env.MNEMON_TEAM_TEST_PROFILE ?? process.env.DSH_HOST_ROOT
const hostRoot = profile === undefined
  ? dirname(realpathSync(new URL('../node_modules/@deepseek-ai/dsh/package.json', import.meta.url)))
  : resolve(profile)

/**
 * Whether this host still ships Agent Teams.
 *
 * DSH removed the Agent Teams packages (`dsh-experimental-agent-team` and
 * `dsh-experimental-tool-agent-team`) before 0.3.0, so the `agentTeams` service
 * and the `spawn_teammate` tool no longer exist to compose against. The
 * compatibility behaviour this spec guards — pausing automatic review while
 * Teams is installed — is unreachable on such a host rather than broken, so the
 * spec skips instead of asserting against a package that is not there.
 */
function shipsAgentTeams(require: NodeJS.Require): boolean {
  try {
    require.resolve('@deepseek-ai/dsh-experimental-agent-team')
    return true
  } catch {
    return false
  }
}

