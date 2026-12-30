import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parse } from 'yaml'
import { MEMORY_PLACEMENT_CAPABILITIES } from 'dsh-tingfeng-source-memory-spaces/contracts'
import { Config as RuntimeConfig } from 'dsh-tingfeng-source-runtime'
import { RUNTIME_MEMORY_LIMIT_MAX_BYTES, RUNTIME_MEMORY_LIMITS } from 'dsh-tingfeng-source-runtime/contracts'
import { Config, resolveConfig } from "../src/host/config.ts"

afterEach(() => vi.unstubAllEnvs())

describe('Mnemon config and resolution', () => {
        it('accepts legacy idleReview configuration keys without exposing or enabling idle review at runtime', () => {
    const parsed = Config({ idleReview: { enabled: true, persistWatermark: true, minIntervalMs: 60_000 }, idleReviewMs: 5000 } as never)
    expect(parsed).toBeDefined()
    const resolved = resolveConfig({ idleReview: { enabled: true, persistWatermark: true, minIntervalMs: 60_000 }, idleReviewMs: 5000 } as never)
    expect('idleReview' in resolved).toBe(false)
    expect('idleReviewMs' in resolved).toBe(false)
  })

  it('materializes conservative defaults', () => {
    expect(resolveConfig({})).toMatchObject({
      storageScope: 'global',
      runtimeUserScope: 'storage',
      timeoutMs: 10_000,
      defaultRecallLimit: 10,
      runtimeMemory: {
        memoryLimitBytes: 10_240,
        userLimitBytes: 4_096,
        maintenanceMaxTokens: 8_192,
      },
      embedding: {
        enabled: false,
        endpoint: 'http://localhost:11434',
        model: '',
        timeoutMs: 3_000,
        circuitCooldownMs: 60_000,
      },
      memoryTopology: {
        id: 'default-three-tier',
        strategyId: 'default-three-tier',
        layers: {
          runtime: { enabled: true, participation: { recall: 'automatic', write: 'automatic', projection: 'automatic', maintenance: 'automatic' }, adapterIds: [] },
          documents: { enabled: true, participation: { recall: 'automatic', write: 'automatic', projection: 'automatic', maintenance: 'automatic' }, adapterIds: [] },
          'memory-spaces': { enabled: true, participation: { recall: 'automatic', write: 'automatic', projection: 'automatic', maintenance: 'automatic' }, adapterIds: [] },
        },
      },
      recallQuality: {
        policy: 'strict-v1',
        lowScoreThreshold: 0.25,
        highScoreThreshold: 0.6,
        candidateMultiplier: 3,
        maxMediumResults: 4,
        maxRankedResults: 4,
        maxUnknownResults: 2,
      },
      routingGuidance: true,
      lifecycleEnabled: true,
      recallMode: 'guided',
      writebackMode: 'guided',
      cliFallback: { enabled: true, commandPath: '' },
      indexSync: { debounceMs: 60_000 },
      displayMode: 'sidebar',
      tabEnabled: true,
      writeEnabled: true,
      remoteAccess: 'read-only',
      conversationInteraction: { turnBar: true, saveAction: true },
      persistenceStrategy: {
        mode: 'manual',
        providerId: 'mnemon-native',
        prompt: '',
        rules: {
          allowedProviderIds: ['mnemon-native'],
          dataBoundary: 'allow-remote',
          requiredCapabilities: [],
          preference: 'balanced',
        },
        providerConnections: {},
      },
      taskAgentModel: { mode: 'inherit' },
      retrieval: {
        maxConcurrentReads: 4,
        briefExcerptChars: 240,
        yuanjiHintMinScore: 0.3,
        localFusion: {
          enabled: true,
          dbPath: '',
          syncIntervalMs: 15_000,
          topK: 4,
          rrfK: 60,
          weights: { lexical: 1, exact: 0.8, relation: 0.6, time: 0.4 },
          linkDiscount: 0.7,
          mmrThreshold: 0.85,
          importanceWeight: 0.05,
        },
      },
    })
  })

  it('resolves retrieval tuning values while keeping legacy configs on P2 defaults', () => {
    const resolved = resolveConfig({
      retrieval: {
        maxConcurrentReads: 8,
        briefExcerptChars: 512,
        yuanjiHintMinScore: 0.42,
        localFusion: { enabled: false, dbPath: '~/tingfeng/fusion.sqlite', topK: 6, weights: { lexical: 2 } },
      } as never,
    })
    expect(resolved.retrieval).toMatchObject({
      maxConcurrentReads: 8,
      briefExcerptChars: 512,
      yuanjiHintMinScore: 0.42,
      localFusion: {
        enabled: false,
        dbPath: join(homedir(), 'tingfeng', 'fusion.sqlite'),
        topK: 6,
        rrfK: 60,
        weights: { lexical: 2, exact: 0.8, relation: 0.6, time: 0.4 },
      },
    })
    expect(() => Config({ retrieval: { maxConcurrentReads: 0 } } as never)).toThrow()
    expect(() => resolveConfig({ retrieval: { localFusion: { topK: 0 } } } as never)).toThrow()
  })

  it('resolves independently switchable memory layer participation without deleting bindings', () => {
    expect(resolveConfig({
      memoryTopology: {
        layers: {
          documents: {
            enabled: false,
            participation: { recall: 'manual', write: 'off' },
            adapterIds: ['openviking', 'openviking'],
          },
        },
      },
    }).memoryTopology.layers.documents).toEqual({
      enabled: false,
      participation: { recall: 'manual', write: 'off', projection: 'automatic', maintenance: 'automatic' },
      adapterIds: ['openviking'],
    })
    expect(() => resolveConfig({ memoryTopology: { strategyId: '../unsafe' } })).toThrow('memory strategy id')
  })

  it('resolves all eight built-in Layer switch combinations without changing the fixed default policy', () => {
    const ids = ['runtime', 'documents', 'memory-spaces'] as const
    for (let mask = 0; mask < 8; mask += 1) {
      const layers = Object.fromEntries(ids.map((id, index) => [id, { enabled: (mask & (1 << index)) !== 0 }]))
      const resolved = resolveConfig({ memoryTopology: { layers } }).memoryTopology.layers
      for (const id of ids) {
        expect(resolved[id]).toEqual({
          enabled: layers[id]!.enabled,
          participation: { recall: 'automatic', write: 'automatic', projection: 'automatic', maintenance: 'automatic' },
          adapterIds: [],
        })
      }
    }
  })

  it('resolves bounded Runtime Memory capacity and maintenance budgets', () => {
    expect(resolveConfig({
      runtimeMemory: {
        memoryLimitBytes: 20_480,
        userLimitBytes: 10_240,
        maintenanceMaxTokens: 32_768,
      },
    }).runtimeMemory).toEqual({
      memoryLimitBytes: 20_480,
      userLimitBytes: 10_240,
      maintenanceMaxTokens: 32_768,
    })
    expect(() => resolveConfig({ runtimeMemory: { memoryLimitBytes: 0 } })).toThrow('MEMORY.md limit')
    expect(() => resolveConfig({ runtimeMemory: { userLimitBytes: 1.5 } })).toThrow('USER.md limit')
    expect(() => resolveConfig({ runtimeMemory: { maintenanceMaxTokens: 1_000_001 } })).toThrow('maintenance maxTokens')
  })

  it('defaults and bounds the Runtime limits as the Runtime Source does', () => {
    // The values stored settings are checked against.
    expect([RUNTIME_MEMORY_LIMITS.memory, RUNTIME_MEMORY_LIMITS.user, RUNTIME_MEMORY_LIMIT_MAX_BYTES]).toEqual([10_240, 4_096, 1_048_576])
    expect(resolveConfig({}).runtimeMemory).toMatchObject({ memoryLimitBytes: RUNTIME_MEMORY_LIMITS.memory, userLimitBytes: RUNTIME_MEMORY_LIMITS.user })
    expect(Config({}).runtimeMemory).toMatchObject({ memoryLimitBytes: RUNTIME_MEMORY_LIMITS.memory, userLimitBytes: RUNTIME_MEMORY_LIMITS.user })
    for (const [key, file] of [['memoryLimitBytes', 'MEMORY.md'], ['userLimitBytes', 'USER.md']] as const) {
      expect(resolveConfig({ runtimeMemory: { [key]: RUNTIME_MEMORY_LIMIT_MAX_BYTES } }).runtimeMemory[key]).toBe(RUNTIME_MEMORY_LIMIT_MAX_BYTES)
      expect(RuntimeConfig({ [key]: RUNTIME_MEMORY_LIMIT_MAX_BYTES })[key]).toBe(RUNTIME_MEMORY_LIMIT_MAX_BYTES)
      expect(() => resolveConfig({ runtimeMemory: { [key]: RUNTIME_MEMORY_LIMIT_MAX_BYTES + 1 } }))
        .toThrow(`dsh-tingfeng: Runtime ${file} limit must be an integer within 1..${RUNTIME_MEMORY_LIMIT_MAX_BYTES} bytes`)
      expect(() => Config({ runtimeMemory: { [key]: RUNTIME_MEMORY_LIMIT_MAX_BYTES + 1 } })).toThrow(`$.runtimeMemory.${key} expected number <= 1048576 but got 1048577`)
      expect(() => RuntimeConfig({ [key]: RUNTIME_MEMORY_LIMIT_MAX_BYTES + 1 })).toThrow(`$.${key} expected number <= 1048576 but got 1048577`)
    }
  })

  it('takes the placement capabilities Memory Spaces lists, and only those', () => {
    const persistenceStrategy = { mode: 'automatic' as const, rules: { requiredCapabilities: [...MEMORY_PLACEMENT_CAPABILITIES] } }
    expect(Config({ persistenceStrategy }).persistenceStrategy?.rules?.requiredCapabilities).toEqual([...MEMORY_PLACEMENT_CAPABILITIES])
    expect(resolveConfig({ persistenceStrategy }).persistenceStrategy.rules.requiredCapabilities).toEqual([...MEMORY_PLACEMENT_CAPABILITIES])
    expect(() => Config({ persistenceStrategy: { rules: { requiredCapabilities: ['telepathy' as never] } } }))
      .toThrow('$.persistenceStrategy.rules.requiredCapabilities[0] expected "graph" | "entities" | "related" | "exact-write" | "link" | "forget" but got "telepathy"')
  })

  it('writes only the code defaults into the Starter patch', () => {
    // The mnemon Entry of the bundle patch, its disabled expression kept as data.
    const rows = parse(readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8'), {
      customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: (value: string) => ({ __jsExpr: value }) }],
    }) as Array<{ insert: Array<{ config: Array<{ id: string; config?: Record<string, unknown> }> }> }>
    const patched = rows[0]!.insert[0]!.config.find(row => row.id === 'mnemon')!.config!
    expect(Object.keys(patched).sort()).toEqual(['defaultRecallLimit', 'embedding', 'lifecycleEnabled', 'recallMode', 'recallQuality',
      'remoteAccess', 'routingGuidance', 'tabEnabled', 'timeoutMs', 'writeEnabled', 'writebackMode'])
    // The defaults DSH's form shows, and the ones the Host applies, which take embedding and recall quality from Memory Spaces.
    expect(Config({})).toMatchObject(patched)
    expect(resolveConfig({})).toMatchObject(patched)
  })

  it('inherits the DSH new-session model by default and validates fixed task routes', () => {
    expect(resolveConfig({}).taskAgentModel).toEqual({ mode: 'inherit' })
    expect(resolveConfig({
      taskAgentModel: { mode: 'fixed', provider: ' deepseek ', model: ' deepseek-chat ' },
    }).taskAgentModel).toEqual({ mode: 'fixed', provider: 'deepseek', model: 'deepseek-chat' })
    expect(() => resolveConfig({ taskAgentModel: { mode: 'fixed', provider: 'deepseek' } }))
      .toThrow('provider and model')
  })

  it('lets an inherited task route follow its conversation only once that is switched on', () => {
    expect(resolveConfig({ taskAgentModel: { mode: 'inherit', followConversation: true } }).taskAgentModel).toEqual({ mode: 'inherit', followConversation: true })
    expect(resolveConfig({ taskAgentModel: { followConversation: false } }).taskAgentModel).toEqual({ mode: 'inherit' })
    // A fixed route names its own model, so the switch has nothing to follow there.
    expect(resolveConfig({
      taskAgentModel: { mode: 'fixed', provider: 'deepseek', model: 'deepseek-chat', followConversation: true },
    }).taskAgentModel).toEqual({ mode: 'fixed', provider: 'deepseek', model: 'deepseek-chat' })
    expect(() => resolveConfig({ taskAgentModel: { mode: 'inherit', followConversation: 'yes' as unknown as boolean } }))
      .toThrow('taskAgentModel.followConversation must be a boolean')
  })

  it('migrates the settings schema empty candidate list to the conservative manual default', () => {
    expect(resolveConfig({ persistenceStrategy: { mode: 'manual', rules: { allowedProviderIds: [] } } }).persistenceStrategy.rules.allowedProviderIds)
      .toEqual(['mnemon-native'])
    expect(() => resolveConfig({ persistenceStrategy: { mode: 'automatic', rules: { allowedProviderIds: [] } } }))
      .toThrow('at least one allowed provider')
  })

  it('keeps explicit conversation-surface opt-outs', () => {
    expect(resolveConfig({ conversationInteraction: { turnBar: false, saveAction: false } }).conversationInteraction)
      .toMatchObject({ turnBar: false, saveAction: false })
  })

  it('still accepts a stored toolviews preference and leaves it out of the resolved config', () => {
    for (const toolviews of [true, false]) {
      const stored = Config({ conversationInteraction: { toolviews, turnBar: false } })
      expect(stored.conversationInteraction).toEqual({ toolviews, turnBar: false, saveAction: true })
      expect(resolveConfig(stored).conversationInteraction).toEqual({ turnBar: false, saveAction: true })
    }
    expect(Config({}).conversationInteraction).toEqual({ toolviews: false, turnBar: true, saveAction: true })
    expect(resolveConfig({}).conversationInteraction).toEqual({ turnBar: true, saveAction: true })
  })

  it('keeps toolviews declared in the schema DSH builds its form from', () => {
    // Undeclared keys pass through the schema, so only this keeps the generated form as it was.
    expect(Object.keys(Config.dict?.conversationInteraction?.dict ?? {})).toEqual(['toolviews', 'turnBar', 'saveAction'])
  })

  it.each(['builtin', 'sidebar'] as const)('preserves displayMode=%s while ignoring legacy storageScope', displayMode => {
    const legacy = { displayMode, storageScope: 'workspace' as const, tabEnabled: false, writeEnabled: false }
    const parsed = Config(legacy)
    expect(resolveConfig(parsed)).toMatchObject({ displayMode, storageScope: 'global', tabEnabled: false, writeEnabled: false })
    expect(resolveConfig({}).displayMode).toBe('sidebar')
    expect(Config({}).displayMode).toBe('sidebar')
    expect(legacy).toEqual({ displayMode, storageScope: 'workspace', tabEnabled: false, writeEnabled: false })
  })

  it('normalizes legacy buildin input to builtin without changing storage, visibility, or caller data', () => {
    const legacy = { displayMode: 'buildin' as const, storageScope: 'workspace' as const, tabEnabled: false }
    expect(resolveConfig(Config(legacy))).toMatchObject({ displayMode: 'builtin', storageScope: 'global', tabEnabled: false })
    expect(resolveConfig(legacy).displayMode).toBe('builtin')
    expect(legacy.displayMode).toBe('buildin')
  })

  it.each(['built-in', 'Builtin', 'unknown', '', true])('rejects invalid displayMode=%s', displayMode => {
    expect(() => Config({ displayMode } as never)).toThrow()
    expect(() => resolveConfig({ displayMode } as never)).toThrow('displayMode')
  })

  it('resolves one global storage scope and keeps only an explicit absolute dataDir override', () => {
    expect(resolveConfig({ storageScope: 'workspace' })).toMatchObject({ storageScope: 'global' })
    expect(resolveConfig({ storageScope: 'custom' })).toMatchObject({ storageScope: 'global' })
    expect(resolveConfig({ dataDir: '/memory/custom' })).toMatchObject({ storageScope: 'global', dataDir: '/memory/custom' })
    expect(() => resolveConfig({ dataDir: 'relative/memory' })).toThrow('absolute')
    expect(() => resolveConfig({ dataDir: '/memory/bad\0path' })).toThrow('null byte')
  })

  it('keeps runtimeUserScope storage/global and rejects invalid USER.md scope', () => {
    expect(resolveConfig({ runtimeUserScope: 'storage' })).toMatchObject({ storageScope: 'global', runtimeUserScope: 'storage' })
    expect(resolveConfig({ storageScope: 'workspace', runtimeUserScope: 'global' })).toMatchObject({ storageScope: 'global', runtimeUserScope: 'global' })
    expect(() => resolveConfig({ runtimeUserScope: 'workspace' as never })).toThrow('USER.md scope')
  })

  it('ignores legacy customPacks/customPackId in resolved config without crashing', () => {
    const resolved = resolveConfig({
      storageScope: 'custom',
      customPackId: 'research',
      customPacks: [{ id: 'research', name: 'Research', dataDir: '~/memory/research' }],
    } as never)
    expect(resolved.storageScope).toBe('global')
    expect(resolved.dataDir).toBeUndefined()
    expect('customPacks' in resolved).toBe(false)
  })

  it('rejects unsafe store names', () => {
    expect(() => resolveConfig({ store: '../other' })).toThrow('store')
    // A store names a Native space's directory, so it takes exactly a space id.
    for (const store of ['default', 'A-1_b', '9lives']) expect(resolveConfig({ store }).store).toBe(store)
    for (const store of ['-lead', '_lead', 'a.b', 'a/b', 'ä', 'a b']) {
      expect(() => resolveConfig({ store }), store).toThrow('dsh-tingfeng: store must match [a-zA-Z0-9][a-zA-Z0-9_-]*')
    }
  })

})

describe('centralized workspace configuration', () => {
  it('resolves legacy storageScope=workspaces to global root with explicit dataDir still honored', () => {
    for (const runtimeUserScope of ['storage', 'global'] as const) {
      for (const dataDir of [undefined, '', '~/central-memory', '/central-memory']) {
        const input = { storageScope: 'workspaces' as const, runtimeUserScope, ...(dataDir === undefined || dataDir === '' ? {} : { dataDir }) }
        const resolved = resolveConfig(Config(input))
        expect(resolved.storageScope).toBe('global')
        expect(resolved.runtimeUserScope).toBe(runtimeUserScope)
      }
    }
    expect(() => resolveConfig({ storageScope: 'workspaces', dataDir: 'relative' })).toThrow('absolute')
    expect(() => resolveConfig({ storageScope: 'workspaces', dataDir: '/root\0' })).toThrow('null byte')
    expect(() => resolveConfig({ storageScope: 'unknown' as never })).toThrow('storageScope')
  })
})
