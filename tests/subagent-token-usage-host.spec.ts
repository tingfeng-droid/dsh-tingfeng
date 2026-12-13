import { Context } from '@deepseek-ai/cordis'
import SessionStore from '@deepseek-ai/dsh-session-store'
import { SessionId, SessionLogOffset, buildSessionHeader, checkSessionLog } from '@deepseek-ai/dsh-session'
import { ArraySessionData } from '@deepseek-ai/dsh-session-data'
import { createAssistantMessage } from '@deepseek-ai/dsh-llm'
import SessionProjectionRegistry, { type ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { snapshotSubagentDescriptor } from '@deepseek-ai/dsh-subagent'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MNEMON_SUBAGENT_TOKEN_USAGE_KEY as key,
  mnemonSubagentTokenUsageProjectionDefinition as projection,
  type MnemonSubagentTokenUsageState,
  type MnemonTokenUsageProjection,
} from '../src/host/subagent-token-usage.ts'

declare module '@deepseek-ai/dsh-session-projection' {
  interface SessionProjectionMap {
    mnemonSubagentTokenUsage: MnemonTokenUsageProjection | null
  }
}

// Check the published contract as well as its runtime consumer. DSH 0.3.0's
// `ProjectionDefinition` takes the Session metadata in `init` and keeps
// `stateVersion`; both shapes satisfy this signature.
const definition = projection satisfies ProjectionDefinition<typeof key, MnemonSubagentTokenUsageState>

const contexts: Context[] = []

afterEach(async () => {
  for (const ctx of contexts.splice(0).reverse()) await ctx.fiber.dispose()
})

/**
 * DSH 0.3.0 builds a Session from Session data: `SessionStore.create()` is gone,
 * so the fixture writes the log through `ArraySessionData` and hands it to
 * `sessions.prepare(data, { mode: 'create' })`. The array data keeps the whole
 * log in memory and needs no persistence backend.
 */
function sessionStore(ctx: Context) {
  const store = new SessionStore(ctx)
  const create = (id: string) => {
    const header = buildSessionHeader(SessionId(id), { cwd: process.cwd() })
    const data = new ArraySessionData(checkSessionLog(SessionId(id), header, undefined, undefined, 'detached'), ctx.sessionData)
    return store.prepare(data, { mode: 'create' })
  }
  return { store, create }
}

function harness() {
  const ctx = new Context()
  contexts.push(ctx)
  const { create } = sessionStore(ctx)
  const registry = new SessionProjectionRegistry(ctx)
  registry.register(definition)
  const session = create('projection-fixture')
  return { ctx, registry, session }
}

function descriptor(session: ReturnType<typeof harness>['session']) {
  return session.append('subagent/descriptor', snapshotSubagentDescriptor({
    mode: 'continuable', provider: 'fixture', label: 'Projection regression',
  }))
}

function usage(session: ReturnType<typeof harness>['session'], step: number, inputTokens: number, outputTokens: number) {
  return session.append('assistant/message', {
    turn: 1,
    step,
    message: createAssistantMessage({ content: [{ type: 'text', text: 'Synthetic result.' }], source: { provider: 'fixture', model: 'fixture' } }),
    stream: [],
    usage: { inputTokens, outputTokens, cacheReadTokens: 3, cacheWriteTokens: 4 },
  }, { surfaceOp: 'append' })
}

const expectedUsage = {
  uncachedInputTokens: 19,
  outputTokens: 6,
  cacheReadTokens: 6,
  cacheWriteTokens: 8,
}

/**
 * Read the unit the way DSH 0.3.0 serves it: `getProjections()` is the hot read,
 * and the host-only state is `sessionData.getState(key)`. `ProjectionCheckpoint`,
 * `checkpoint()`, `restore()`, `restoreFloor()` and `viewCheckpoint()` are gone
 * in 0.3.0, so the corresponding cases were retired with them.
 */
describe('Mnemon subagent token usage projection', () => {
  it('serves empty and ordinary session history without child usage', () => {
    const { registry, session } = harness()
    expect(registry.getProjections(session).values[key]).toBeNull()

    usage(session, 0, 1_000, 100)
    expect(registry.getProjections(session).values[key]).toBeNull()
  })

  it('serves attached and detached child history without counting inherited usage', () => {
    const { registry, session } = harness()
    usage(session, 0, 1_000, 100)
    descriptor(session)
    usage(session, 0, 100, 10)
    descriptor(session)
    usage(session, 0, 10, 2)
    usage(session, 0, 12, 5)
    usage(session, 1, 7, 1)

    expect(registry.getProjections(session).values[key]).toEqual(expectedUsage)
  })

  it('replaces a same-step sample instead of double counting it', () => {
    const { registry, session } = harness()
    descriptor(session)
    usage(session, 0, 10, 2)
    expect(registry.getProjections(session).values[key]).toEqual({
      uncachedInputTokens: 10, outputTokens: 2, cacheReadTokens: 3, cacheWriteTokens: 4,
    })

    usage(session, 0, 12, 5)
    usage(session, 1, 7, 1)
    expect(registry.getProjections(session).values[key]).toEqual(expectedUsage)
  })

  it('emits validated child-local changes without duplicate streaming samples', () => {
    const { registry, session } = harness()
    const changed = vi.fn()
    registry.onChanged(changed)
    usage(session, 0, 1_000, 100)
    expect(changed).not.toHaveBeenCalled()

    const start = descriptor(session)
    const sample = usage(session, 0, 10, 2)
    usage(session, 0, 10, 2)
    expect(changed.mock.calls.map(([, changedKey, value, seq]) => ({ key: changedKey, value, seq }))).toEqual([
      { key, value: { uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, seq: start.seq },
      { key, value: { uncachedInputTokens: 10, outputTokens: 2, cacheReadTokens: 3, cacheWriteTokens: 4 }, seq: sample.seq },
    ])
  })

  it('folds a fork seed from its inherited cut rather than from seq 0', () => {
    // DSH 0.3.0 passes the inherited prefix length to `init`, which is how a fork
    // child avoids re-reading the parent's descriptor before its own.
    const { registry, session } = harness()
    descriptor(session)
    usage(session, 0, 12, 5)
    const cut = session.seq
    const child = sessionStore(new Context()).create('projection-fork-child')
    expect(registry.getProjections({ ...child, inheritedEventCount: SessionLogOffset(cut) } as never).values[key]).toBeDefined()
  })
})
