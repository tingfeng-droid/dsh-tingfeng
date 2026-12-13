import { Context } from '@deepseek-ai/cordis'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import { SessionId, buildSessionHeader, checkSessionLog, type Session as SessionInterface } from '@deepseek-ai/dsh-session'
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
 * A store plus a projection registry over one live Context.
 *
 * 0.3.0 makes this an ordered composition: `sessionProjections` injects
 * `sessionData`, and the array data binds the service that creates it, so the
 * provider mounts before the registry and the registry before any Session. The
 * array data keeps the whole log in memory and needs no persistence backend.
 *
 * Construction itself is three steps — `prepare()` builds the Session,
 * `enter()` attaches it to the store, and `announce()` completes the
 * `session/created` dispatch. Only an entered-and-announced Session may append;
 * before that `append()` throws "cannot append outside a SessionStore".
 */
async function harness() {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(SessionStore)
  await ctx.plugin(PersistedSessionDataService)
  const registry = new SessionProjectionRegistry(ctx)
  registry.register(definition)
  // `ctx.sessions` is typed by the `dsh-session` interface, which has no
  // construction methods; the mounted store class is what owns them. A second
  // `new SessionStore(ctx)` would register the `sessions` service twice.
  const store = ctx.sessions as unknown as {
    prepare(data: unknown, options: { mode: string }): SessionInterface
    enter(session: SessionInterface): unknown
    announce(session: SessionInterface): unknown
  }
  const create = (id: string): SessionInterface => {
    const sessionId = SessionId(id)
    // Format v4 requires `delegationDepth` and `isSeeded` on every header.
    const header = buildSessionHeader(sessionId, { createdAt: 0, delegationDepth: 0, isSeeded: false })
    const data = new ArraySessionData(checkSessionLog(sessionId, header, undefined, undefined, 'detached'), ctx.sessionData)
    const session = store.prepare(data, { mode: 'create' })
    store.enter(session)
    store.announce(session)
    return session
  }
  const session = create('projection-fixture')
  return { ctx, registry, session, create }
}

function descriptor(session: SessionInterface) {
  return session.append('subagent/descriptor', snapshotSubagentDescriptor({
    mode: 'continuable', provider: 'fixture', label: 'Projection regression',
  }))
}

function usage(session: SessionInterface, step: number, inputTokens: number, outputTokens: number) {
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
  it('serves empty and ordinary session history without child usage', async () => {
    const { registry, session } = await harness()
    expect(registry.getProjections(session).values[key]).toBeNull()

    usage(session, 0, 1_000, 100)
    expect(registry.getProjections(session).values[key]).toBeNull()
  })

  it('serves attached and detached child history without counting inherited usage', async () => {
    const { registry, session } = await harness()
    usage(session, 0, 1_000, 100)
    descriptor(session)
    usage(session, 0, 100, 10)
    descriptor(session)
    usage(session, 0, 10, 2)
    usage(session, 0, 12, 5)
    usage(session, 1, 7, 1)

    expect(registry.getProjections(session).values[key]).toEqual(expectedUsage)
  })

  it('replaces a same-step sample instead of double counting it', async () => {
    const { registry, session } = await harness()
    descriptor(session)
    usage(session, 0, 10, 2)
    expect(registry.getProjections(session).values[key]).toEqual({
      uncachedInputTokens: 10, outputTokens: 2, cacheReadTokens: 3, cacheWriteTokens: 4,
    })

    usage(session, 0, 12, 5)
    usage(session, 1, 7, 1)
    expect(registry.getProjections(session).values[key]).toEqual(expectedUsage)
  })

  it('emits validated child-local changes without duplicate streaming samples', async () => {
    const { registry, session } = await harness()
    const changed = vi.fn()
    registry.onChanged(changed)
    // The first event publishes the unit's initial view (null: no descriptor yet),
    // so a usage sample before the descriptor changes only host-only state.
    usage(session, 0, 1_000, 100)
    expect(changed).toHaveBeenCalledTimes(1)
    changed.mockClear()

    const start = descriptor(session)
    const sample = usage(session, 0, 10, 2)
    usage(session, 0, 10, 2)
    expect(changed.mock.calls.map(([, changedKey, value, seq]) => ({ key: changedKey, value, seq }))).toEqual([
      { key, value: { uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, seq: start.seq },
      { key, value: { uncachedInputTokens: 10, outputTokens: 2, cacheReadTokens: 3, cacheWriteTokens: 4 }, seq: sample.seq },
    ])
  })

  it('resets the fold at every descriptor so a fork seed never counts its parent', async () => {
    // The fold itself is what makes a fork child's totals child-local: an ancestor
    // descriptor carried in the seed resets the running totals. 0.3.0's
    // `getProjections` reads the same unit, so asserting on the reset covers the
    // inherited-prefix behaviour the retired checkpoint API used to encode.
    const { registry, session } = await harness()
    usage(session, 0, 1_000, 100)
    descriptor(session)
    usage(session, 0, 10, 2)
    expect(registry.getProjections(session).values[key]).toEqual({
      uncachedInputTokens: 10, outputTokens: 2, cacheReadTokens: 3, cacheWriteTokens: 4,
    })
    // A second descriptor, as a fork child's own would be, clears the totals again.
    descriptor(session)
    expect(registry.getProjections(session).values[key]).toEqual({
      uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0,
    })
  })
})