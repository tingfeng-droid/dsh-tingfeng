import z from '@deepseek-ai/schemastery'
import { isAbsolute } from 'node:path'
import { normalizeDisplayMode } from './display-mode.ts'
import { schema as MemoryViewConfig, preferences as validateMemoryViewPreferences } from './view-preferences.ts'
import { resolveEmbedding, resolvePersistenceStrategy, resolveRecallQuality, resolveRetrieval } from 'dsh-tingfeng-source-memory-spaces'
import { MEMORY_PLACEMENT_CAPABILITIES, MEMORY_SPACE_ID_PATTERN } from 'dsh-tingfeng-source-memory-spaces/contracts'

export { resolveEmbedding, resolvePersistenceStrategy, resolveRecallQuality, resolveRetrieval } from 'dsh-tingfeng-source-memory-spaces'
import {
  DEFAULT_EMBEDDING_ENDPOINT,
  DEFAULT_EMBEDDING_MODEL,
  DEFAULT_EMBEDDING_PROTOCOL,
  DEFAULT_EMBEDDING_TIMEOUT_MS,
  DEFAULT_EMBEDDING_CIRCUIT_COOLDOWN_MS,
  DEFAULT_LOCAL_FUSION_ENABLED,
  DEFAULT_LOCAL_FUSION_IMPORTANCE_WEIGHT,
  DEFAULT_LOCAL_FUSION_LINK_DISCOUNT,
  DEFAULT_LOCAL_FUSION_MMR_THRESHOLD,
  DEFAULT_LOCAL_FUSION_RRF_K,
  DEFAULT_LOCAL_FUSION_SYNC_INTERVAL_MS,
  DEFAULT_LOCAL_FUSION_TOP_K,
  DEFAULT_LOCAL_FUSION_WEIGHTS,
  DEFAULT_RECALL_CANDIDATE_MULTIPLIER,
  DEFAULT_RECALL_HIGH_SCORE_THRESHOLD,
  DEFAULT_RECALL_LIMIT,
  DEFAULT_RECALL_LOW_SCORE_THRESHOLD,
  DEFAULT_RECALL_MAX_MEDIUM_RESULTS,
  DEFAULT_RECALL_MAX_RANKED_RESULTS,
  DEFAULT_RECALL_MAX_UNKNOWN_RESULTS,
  DEFAULT_RECALL_QUALITY_POLICY,
  DEFAULT_RETRIEVAL_BRIEF_EXCERPT_CHARS,
  DEFAULT_RETRIEVAL_MAX_CONCURRENT_READS,
  DEFAULT_RETRIEVAL_YUANJI_HINT_MIN_SCORE,
  DEFAULT_RUNTIME_MAINTENANCE_MAX_TOKENS,
  DEFAULT_RUNTIME_MEMORY_LIMIT_BYTES,
  DEFAULT_RUNTIME_USER_LIMIT_BYTES,
  DEFAULT_TIMEOUT_MS,
  MAX_RUNTIME_MAINTENANCE_MAX_TOKENS,
  MAX_RUNTIME_MEMORY_LIMIT_BYTES,
  MNEMON_EMBEDDING_PROTOCOLS,
} from './config-values.ts'
import type {
  Config as SharedConfig,
  CustomPackConfig as SharedCustomPackConfig,
  InteractionConfig as SharedInteractionConfig,
  MemoryPersistenceStrategy,
  MemoryTopologyConfig,
  MemoryProviderConnection,
  RecallQualityConfig,
  ResolvedConfig as SharedResolvedConfig,
  ResolvedInteractionConfig as SharedResolvedInteractionConfig,
  RetrievalConfig,
  RuntimeMemoryConfig,
  IndexSyncConfig,
  ResolvedIndexSyncConfig,
  ResolvedShortIdConfig,
  ResolvedTaskAgentModelConfig,
  ShortIdConfig,
  TaskAgentModelConfig,
} from "./protocol.ts"

export {
  DEFAULT_EMBEDDING_ENDPOINT,
  DEFAULT_EMBEDDING_MODEL,
  DEFAULT_EMBEDDING_PROTOCOL,
  DEFAULT_EMBEDDING_TIMEOUT_MS,
  DEFAULT_EMBEDDING_CIRCUIT_COOLDOWN_MS,
  DEFAULT_RECALL_CANDIDATE_MULTIPLIER,
  DEFAULT_RECALL_HIGH_SCORE_THRESHOLD,
  DEFAULT_RECALL_LIMIT,
  DEFAULT_RECALL_LOW_SCORE_THRESHOLD,
  DEFAULT_RECALL_MAX_MEDIUM_RESULTS,
  DEFAULT_RECALL_MAX_RANKED_RESULTS,
  DEFAULT_RECALL_MAX_UNKNOWN_RESULTS,
  DEFAULT_RECALL_QUALITY_POLICY,
  DEFAULT_RUNTIME_MAINTENANCE_MAX_TOKENS,
  DEFAULT_RUNTIME_MEMORY_LIMIT_BYTES,
  DEFAULT_RUNTIME_USER_LIMIT_BYTES,
  DEFAULT_TIMEOUT_MS,
  MAX_RUNTIME_MAINTENANCE_MAX_TOKENS,
  MAX_RUNTIME_MEMORY_LIMIT_BYTES,
} from './config-values.ts'
export type Config = SharedConfig
export type CustomPackConfig = SharedCustomPackConfig
export type InteractionConfig = SharedInteractionConfig
export type ResolvedConfig = SharedResolvedConfig
export type ResolvedInteractionConfig = SharedResolvedInteractionConfig

export const InteractionConfig: z<InteractionConfig> = z.object({
  turnBar: z.boolean().default(true),
  saveAction: z.boolean().default(true),
})


const MemoryProviderConnectionSchema: z<MemoryProviderConnection> = z.dict(z.union([z.string(), z.number(), z.boolean()]))
const MemoryPersistenceStrategySchema = z.object({
  mode: z.union(['manual', 'automatic'] as const),
  providerId: z.string(),
  prompt: z.string(),
  rules: z.object({
    allowedProviderIds: z.array(z.string()),
    dataBoundary: z.union(['allow-remote', 'local-only'] as const),
    requiredCapabilities: z.array(z.union(MEMORY_PLACEMENT_CAPABILITIES)),
    preference: z.union(['balanced', 'local-first', 'shared-first'] as const),
  }),
  providerConnections: z.dict(MemoryProviderConnectionSchema),
}) as unknown as z<MemoryPersistenceStrategy>

const TaskAgentModelSchema: z<TaskAgentModelConfig> = z.object({
  mode: z.union(['inherit', 'fixed'] as const).default('inherit'),
  provider: z.string().default(''),
  model: z.string().default(''),
  followConversation: z.boolean().default(false),
})

const MnemonEmbeddingSchema = z.object({
  enabled: z.boolean().default(false),
  endpoint: z.string().default(DEFAULT_EMBEDDING_ENDPOINT),
  model: z.string().default(DEFAULT_EMBEDDING_MODEL),
  apiKey: z.string().default(''),
  protocol: z.union(MNEMON_EMBEDDING_PROTOCOLS).default(DEFAULT_EMBEDDING_PROTOCOL),
  timeoutMs: z.number().step(1).min(1).max(120_000).default(DEFAULT_EMBEDDING_TIMEOUT_MS),
  circuitCooldownMs: z.number().step(1).min(0).max(3_600_000).default(DEFAULT_EMBEDDING_CIRCUIT_COOLDOWN_MS),
})

const RecallQualitySchema: z<RecallQualityConfig> = z.object({
  policy: z.string().default(DEFAULT_RECALL_QUALITY_POLICY),
  lowScoreThreshold: z.number().min(0).max(1).default(DEFAULT_RECALL_LOW_SCORE_THRESHOLD),
  highScoreThreshold: z.number().min(0).max(1).default(DEFAULT_RECALL_HIGH_SCORE_THRESHOLD),
  candidateMultiplier: z.number().step(1).min(1).max(5).default(DEFAULT_RECALL_CANDIDATE_MULTIPLIER),
  maxMediumResults: z.number().step(1).min(0).max(50).default(DEFAULT_RECALL_MAX_MEDIUM_RESULTS),
  maxRankedResults: z.number().step(1).min(0).max(50).default(DEFAULT_RECALL_MAX_RANKED_RESULTS),
  maxUnknownResults: z.number().step(1).min(0).max(50).default(DEFAULT_RECALL_MAX_UNKNOWN_RESULTS),
})

const LocalFusionSchema = z.object({
  enabled: z.boolean().default(DEFAULT_LOCAL_FUSION_ENABLED),
  dbPath: z.string().default(''),
  syncIntervalMs: z.number().step(1).min(0).max(3_600_000).default(DEFAULT_LOCAL_FUSION_SYNC_INTERVAL_MS),
  topK: z.number().step(1).min(1).max(10).default(DEFAULT_LOCAL_FUSION_TOP_K),
  rrfK: z.number().min(1).max(1000).default(DEFAULT_LOCAL_FUSION_RRF_K),
  weights: z.object({
    lexical: z.number().min(0).max(10).default(DEFAULT_LOCAL_FUSION_WEIGHTS.lexical),
    exact: z.number().min(0).max(10).default(DEFAULT_LOCAL_FUSION_WEIGHTS.exact),
    relation: z.number().min(0).max(10).default(DEFAULT_LOCAL_FUSION_WEIGHTS.relation),
    time: z.number().min(0).max(10).default(DEFAULT_LOCAL_FUSION_WEIGHTS.time),
  }).default({
    lexical: DEFAULT_LOCAL_FUSION_WEIGHTS.lexical,
    exact: DEFAULT_LOCAL_FUSION_WEIGHTS.exact,
    relation: DEFAULT_LOCAL_FUSION_WEIGHTS.relation,
    time: DEFAULT_LOCAL_FUSION_WEIGHTS.time,
  }),
  linkDiscount: z.number().min(0).max(1).default(DEFAULT_LOCAL_FUSION_LINK_DISCOUNT),
  mmrThreshold: z.number().min(0).max(1).default(DEFAULT_LOCAL_FUSION_MMR_THRESHOLD),
  importanceWeight: z.number().min(0).max(1).default(DEFAULT_LOCAL_FUSION_IMPORTANCE_WEIGHT),
})

const RetrievalSchema: z<RetrievalConfig> = z.object({
  maxConcurrentReads: z.number().step(1).min(1).max(32).default(DEFAULT_RETRIEVAL_MAX_CONCURRENT_READS),
  briefExcerptChars: z.number().step(1).min(40).max(2000).default(DEFAULT_RETRIEVAL_BRIEF_EXCERPT_CHARS),
  yuanjiHintMinScore: z.number().min(0).max(1).default(DEFAULT_RETRIEVAL_YUANJI_HINT_MIN_SCORE),
  localFusion: LocalFusionSchema.default({
    enabled: DEFAULT_LOCAL_FUSION_ENABLED,
    dbPath: '',
    syncIntervalMs: DEFAULT_LOCAL_FUSION_SYNC_INTERVAL_MS,
    topK: DEFAULT_LOCAL_FUSION_TOP_K,
    rrfK: DEFAULT_LOCAL_FUSION_RRF_K,
    weights: {
      lexical: DEFAULT_LOCAL_FUSION_WEIGHTS.lexical,
      exact: DEFAULT_LOCAL_FUSION_WEIGHTS.exact,
      relation: DEFAULT_LOCAL_FUSION_WEIGHTS.relation,
      time: DEFAULT_LOCAL_FUSION_WEIGHTS.time,
    },
    linkDiscount: DEFAULT_LOCAL_FUSION_LINK_DISCOUNT,
    mmrThreshold: DEFAULT_LOCAL_FUSION_MMR_THRESHOLD,
    importanceWeight: DEFAULT_LOCAL_FUSION_IMPORTANCE_WEIGHT,
  }),
})

const RuntimeMemorySchema: z<RuntimeMemoryConfig> = z.object({
  memoryLimitBytes: z.number().step(1).min(1).max(MAX_RUNTIME_MEMORY_LIMIT_BYTES).default(DEFAULT_RUNTIME_MEMORY_LIMIT_BYTES),
  userLimitBytes: z.number().step(1).min(1).max(MAX_RUNTIME_MEMORY_LIMIT_BYTES).default(DEFAULT_RUNTIME_USER_LIMIT_BYTES),
  maintenanceMaxTokens: z.number().step(1).min(1).max(MAX_RUNTIME_MAINTENANCE_MAX_TOKENS).default(DEFAULT_RUNTIME_MAINTENANCE_MAX_TOKENS),
})

const ShortIdsSchema: z<ShortIdConfig> = z.object({
  enabled: z.boolean().default(false),
  prefix: z.string().default('Z'),
  digits: z.number().step(1).min(1).max(9).default(3),
})

/**
 * The generated half of a cold-library index.
 *
 * Off by default, and every part of it is optional: a profile that names no
 * `targetPath` gets no file, and one that names no model gets the entry's own
 * first line where a summary would go.
 */
const IndexSyncSchema: z<IndexSyncConfig> = z.object({
  enabled: z.boolean().default(false),
  targetPath: z.string().default(''),
  beginMarker: z.string().default('<!-- AUTO-GENERATED:BEGIN 这一段由 dsh-tingfeng 生成，手改会被覆盖 -->'),
  endMarker: z.string().default('<!-- AUTO-GENERATED:END -->'),
  debounceMs: z.number().step(1).min(0).max(3_600_000).default(60_000),
  summary: z.object({
    provider: z.union(['ollama', 'none'] as const).default('none'),
    endpoint: z.string().default('http://127.0.0.1:11434'),
    model: z.string().default('qwen3.5:4b'),
    maxChars: z.number().step(1).min(10).max(200).default(60),
  }).default({}),
})

const MemoryParticipationModeSchema = z.union(['off', 'manual', 'automatic'] as const)
const MemoryLayerConfigSchema = z.object({
  enabled: z.boolean().default(true),
  participation: z.object({
    recall: MemoryParticipationModeSchema.default('automatic'),
    write: MemoryParticipationModeSchema.default('automatic'),
    projection: MemoryParticipationModeSchema.default('automatic'),
    maintenance: MemoryParticipationModeSchema.default('automatic'),
  }).default({ recall: 'automatic', write: 'automatic', projection: 'automatic', maintenance: 'automatic' }),
  adapterIds: z.array(z.string()).default([]),
})
const MemoryTopologySchema: z<MemoryTopologyConfig> = z.object({
  id: z.string().default('default-three-tier'),
  strategyId: z.string().default('default-three-tier'),
  layers: z.dict(MemoryLayerConfigSchema).default({}),
})

export const Config: z<Config> = z.object({
  // Bundle wiring, not an end-user memory setting. Keep the legacy root
  // behavior by default while allowing cordis.patch.yml to compose the public
  // Source/Strategy Entries without double registration.
  // Keep this optional in the schema so legacy dataDir-only installs still
  // resolve to the custom scope instead of being silently reset to global.
  storageScope: z.union(['global', 'workspace', 'custom', 'workspaces'] as const),
  runtimeUserScope: z.union(['storage', 'global'] as const).default('storage'),
  cliPath: z.string().default(''),
  dataDir: z.string().default(''),
  store: z.string().default(''),
  // Memory Spaces' own configuration takes 1–600,000 ms for the same value. One range for both is
  // on the roadmap (docs/plans/review-gaps-2026-10.md, item 4); until then each keeps its own,
  // so that stored values validate as they did.
  timeoutMs: z.number().step(1).min(100).max(120_000).default(DEFAULT_TIMEOUT_MS),
  defaultRecallLimit: z.number().step(1).min(1).max(50).default(DEFAULT_RECALL_LIMIT),
  runtimeMemory: RuntimeMemorySchema.default({
    memoryLimitBytes: DEFAULT_RUNTIME_MEMORY_LIMIT_BYTES,
    userLimitBytes: DEFAULT_RUNTIME_USER_LIMIT_BYTES,
    maintenanceMaxTokens: DEFAULT_RUNTIME_MAINTENANCE_MAX_TOKENS,
  }),
  embedding: MnemonEmbeddingSchema.default({
    enabled: false,
    endpoint: DEFAULT_EMBEDDING_ENDPOINT,
    model: DEFAULT_EMBEDDING_MODEL,
    apiKey: '',
    protocol: DEFAULT_EMBEDDING_PROTOCOL,
    timeoutMs: DEFAULT_EMBEDDING_TIMEOUT_MS,
    circuitCooldownMs: DEFAULT_EMBEDDING_CIRCUIT_COOLDOWN_MS,
  }),
  memoryTopology: MemoryTopologySchema.default({ id: 'default-three-tier', strategyId: 'default-three-tier', layers: {} }),
  memoryView: MemoryViewConfig.default({ strategyTypeId: 'default-three-tier', entries: {} }),
  legacySettingsImported: z.boolean(),
  recallQuality: RecallQualitySchema.default({
    policy: DEFAULT_RECALL_QUALITY_POLICY,
    lowScoreThreshold: DEFAULT_RECALL_LOW_SCORE_THRESHOLD,
    highScoreThreshold: DEFAULT_RECALL_HIGH_SCORE_THRESHOLD,
    candidateMultiplier: DEFAULT_RECALL_CANDIDATE_MULTIPLIER,
    maxMediumResults: DEFAULT_RECALL_MAX_MEDIUM_RESULTS,
    maxRankedResults: DEFAULT_RECALL_MAX_RANKED_RESULTS,
    maxUnknownResults: DEFAULT_RECALL_MAX_UNKNOWN_RESULTS,
  }),
  retrieval: RetrievalSchema.default({
    maxConcurrentReads: DEFAULT_RETRIEVAL_MAX_CONCURRENT_READS,
    briefExcerptChars: DEFAULT_RETRIEVAL_BRIEF_EXCERPT_CHARS,
    yuanjiHintMinScore: DEFAULT_RETRIEVAL_YUANJI_HINT_MIN_SCORE,
    localFusion: {
      enabled: DEFAULT_LOCAL_FUSION_ENABLED,
      dbPath: '',
      syncIntervalMs: DEFAULT_LOCAL_FUSION_SYNC_INTERVAL_MS,
      topK: DEFAULT_LOCAL_FUSION_TOP_K,
      rrfK: DEFAULT_LOCAL_FUSION_RRF_K,
      weights: {
        lexical: DEFAULT_LOCAL_FUSION_WEIGHTS.lexical,
        exact: DEFAULT_LOCAL_FUSION_WEIGHTS.exact,
        relation: DEFAULT_LOCAL_FUSION_WEIGHTS.relation,
        time: DEFAULT_LOCAL_FUSION_WEIGHTS.time,
      },
      linkDiscount: DEFAULT_LOCAL_FUSION_LINK_DISCOUNT,
      mmrThreshold: DEFAULT_LOCAL_FUSION_MMR_THRESHOLD,
      importanceWeight: DEFAULT_LOCAL_FUSION_IMPORTANCE_WEIGHT,
    },
  }),
  routingGuidance: z.boolean().default(true),
  // Retain the raw alias here so startup can migrate the exact stored field.
  displayMode: z.union(['sidebar', 'builtin', 'buildin'] as const).default('sidebar'),
  tabEnabled: z.boolean().default(true),
  writeEnabled: z.boolean().default(true),
  remoteAccess: z.union(['read-only', 'trusted-host'] as const).default('read-only'),
  lifecycleEnabled: z.boolean().default(true),
  recallMode: z.union(['guided', 'off'] as const).default('guided'),
  writebackMode: z.union(['guided', 'off'] as const).default('guided'),
  // Deprecated: accepted for validation of old profiles, never resolved or started.
  idleReviewMs: z.number().step(1).min(5_000).max(600_000),
  idleReview: z.dict(z.any()),
  cliFallback: z.object({
    enabled: z.boolean().default(true),
    commandPath: z.string().default(''),
  }).default({ enabled: true, commandPath: '' }),  // Conversation surfaces default on and remain independently switchable live.
  // `toolviews` switches nothing. Its declaration only keeps the form DSH
  // generates from this schema, and the default it fills in, as they were:
  // stored values would validate without it, since undeclared keys pass
  // through. Settings writes refuse it and the resolved config leaves it out.
  conversationInteraction: z.object({
    toolviews: z.boolean().default(false),
    turnBar: z.boolean().default(true),
    saveAction: z.boolean().default(true),
  }).default({ toolviews: false, turnBar: true, saveAction: true }),
  // Declared so DSH applies a change live, as it does every other key here.
  persistenceStrategy: MemoryPersistenceStrategySchema.default({ mode: 'manual', providerId: 'mnemon-native', prompt: '', rules: { allowedProviderIds: ['mnemon-native'], dataBoundary: 'allow-remote', requiredCapabilities: [], preference: 'balanced' }, providerConnections: {} }),
  taskAgentModel: TaskAgentModelSchema.default({ mode: 'inherit', provider: '', model: '', followConversation: false }),
  // Off by default: a handle table is one machine's addition to its own
  // workflow, and a machine that never asked for it must not grow one.
  shortIds: ShortIdsSchema.default({ enabled: false, prefix: 'Z', digits: 3 }),
  // Also off by default, and it writes a file: a profile has to name the target
  // before anything is touched.
  indexSync: IndexSyncSchema.default({ enabled: false, targetPath: '', beginMarker: '<!-- AUTO-GENERATED:BEGIN 这一段由 dsh-tingfeng 生成，手改会被覆盖 -->', endMarker: '<!-- AUTO-GENERATED:END -->', debounceMs: 60_000 }),
  // A gate on writing memory, rules and the index: off until a profile opts in,
  // because the package ships publicly and this is one machine's workflow.
  skillGate: z.object({
    enabled: z.boolean().default(false),
    instruction: z.string().max(600).default(''),
  }).default({ enabled: false, instruction: '' }),
  // Off by default. Declared so the settings form can save it live, and DSH's
  // approval pipeline asks before every model-facing memory write tool runs.
  confirmMemoryWrites: z.boolean().default(false),
  // Dead simple string list of existing absolute workspace directories; empty
  // by default means every workspace participates.
  excludedWorkspaces: z.array(z.string()).default([]),
})

export function resolveInteractionConfig(config: InteractionConfig = {}): ResolvedInteractionConfig {
  return {
    turnBar: config.turnBar ?? true,
    saveAction: config.saveAction ?? true,
  }
}

function optionalText(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === '' ? undefined : trimmed
}

/**
 * Resolve the handle table's shape.
 *
 * The validation mirrors `ShortIdStore`, which refuses the same shapes: failing
 * here names the field, while failing at first write would only surface once a
 * user tried to save a memory.
 */
/**
 * Resolve the index-sync block.
 *
 * A configured-but-empty target is a mistake worth naming here: the feature
 * would look switched on while writing nothing, and the user would be looking for
 * a file that never appears.
 */
function resolveIndexSync(value: IndexSyncConfig | undefined): ResolvedIndexSyncConfig {
  const enabled = value?.enabled ?? false
  if (typeof enabled !== 'boolean') throw new Error('dsh-tingfeng: indexSync.enabled must be a boolean')
  const targetPath = value?.targetPath ?? ''
  if (enabled && targetPath.trim() === '') throw new Error('dsh-tingfeng: indexSync.targetPath is required when indexSync.enabled is true')
  const beginMarker = value?.beginMarker ?? '<!-- AUTO-GENERATED:BEGIN 这一段由 dsh-tingfeng 生成，手改会被覆盖 -->'
  const endMarker = value?.endMarker ?? '<!-- AUTO-GENERATED:END -->'
  if (beginMarker === endMarker) throw new Error('dsh-tingfeng: indexSync markers must differ')
  const debounceMs = value?.debounceMs ?? 60_000
  if (!Number.isSafeInteger(debounceMs) || debounceMs < 0 || debounceMs > 3_600_000) throw new Error('dsh-tingfeng: indexSync.debounceMs must be 0-3600000')
  const summary = value?.summary
  const provider = summary?.provider ?? 'none'
  if (provider !== 'ollama' && provider !== 'none') throw new Error('dsh-tingfeng: indexSync.summary.provider must be ollama or none')
  const maxChars = summary?.maxChars ?? 60
  if (!Number.isSafeInteger(maxChars) || maxChars < 10 || maxChars > 200) throw new Error('dsh-tingfeng: indexSync.summary.maxChars must be 10-200')
  return {
    enabled,
    targetPath: targetPath.trim(),
    beginMarker,
    endMarker,
    debounceMs,
    summary: {
      provider,
      endpoint: (summary?.endpoint ?? 'http://127.0.0.1:11434').trim(),
      model: (summary?.model ?? 'qwen3.5:4b').trim(),
      maxChars,
    },
  }
}

function resolveShortIds(value: ShortIdConfig | undefined): ResolvedShortIdConfig {
  const enabled = value?.enabled ?? false
  if (typeof enabled !== 'boolean') throw new Error('dsh-tingfeng: shortIds.enabled must be a boolean')
  const prefix = value?.prefix ?? 'Z'
  if (!/^[A-Za-z]{1,8}$/u.test(prefix)) throw new Error('dsh-tingfeng: shortIds.prefix must be 1-8 ASCII letters')
  const digits = value?.digits ?? 3
  if (!Number.isSafeInteger(digits) || digits < 1 || digits > 9) throw new Error('dsh-tingfeng: shortIds.digits must be 1-9')
  return { enabled, prefix, digits }
}

function resolveTaskAgentModel(value: TaskAgentModelConfig | undefined): ResolvedTaskAgentModelConfig {
  const mode = value?.mode ?? 'inherit'
  if (mode !== 'inherit' && mode !== 'fixed') throw new Error(`dsh-tingfeng: unsupported task Agent model mode: ${String(mode)}`)
  const follow = value?.followConversation
  if (follow !== undefined && typeof follow !== 'boolean') throw new Error('dsh-tingfeng: taskAgentModel.followConversation must be a boolean')
  // A fixed route names its own model, so only an inherited one can follow a conversation.
  if (mode === 'inherit') return follow === true ? { mode, followConversation: true } : { mode }
  const provider = optionalText(value?.provider)
  const model = optionalText(value?.model)
  if (provider === undefined || model === undefined) throw new Error('dsh-tingfeng: a fixed task Agent model requires both provider and model')
  if (provider.length > 200 || model.length > 300) throw new Error('dsh-tingfeng: task Agent provider or model id is too long')
  return { mode, provider, model }
}

function resolveRuntimeMemory(value: RuntimeMemoryConfig | undefined): SharedResolvedConfig['runtimeMemory'] {
  const memoryLimitBytes = value?.memoryLimitBytes ?? DEFAULT_RUNTIME_MEMORY_LIMIT_BYTES
  const userLimitBytes = value?.userLimitBytes ?? DEFAULT_RUNTIME_USER_LIMIT_BYTES
  const maintenanceMaxTokens = value?.maintenanceMaxTokens ?? DEFAULT_RUNTIME_MAINTENANCE_MAX_TOKENS
  if (!Number.isInteger(memoryLimitBytes) || memoryLimitBytes < 1 || memoryLimitBytes > MAX_RUNTIME_MEMORY_LIMIT_BYTES) {
    throw new Error(`dsh-tingfeng: Runtime MEMORY.md limit must be an integer within 1..${MAX_RUNTIME_MEMORY_LIMIT_BYTES} bytes`)
  }
  if (!Number.isInteger(userLimitBytes) || userLimitBytes < 1 || userLimitBytes > MAX_RUNTIME_MEMORY_LIMIT_BYTES) {
    throw new Error(`dsh-tingfeng: Runtime USER.md limit must be an integer within 1..${MAX_RUNTIME_MEMORY_LIMIT_BYTES} bytes`)
  }
  if (!Number.isInteger(maintenanceMaxTokens) || maintenanceMaxTokens < 1 || maintenanceMaxTokens > MAX_RUNTIME_MAINTENANCE_MAX_TOKENS) {
    throw new Error(`dsh-tingfeng: Runtime maintenance maxTokens must be an integer within 1..${MAX_RUNTIME_MAINTENANCE_MAX_TOKENS}`)
  }
  return { memoryLimitBytes, userLimitBytes, maintenanceMaxTokens }
}

const MEMORY_COMPONENT_ID = /^[a-z][a-z0-9-]{0,127}$/u
const MEMORY_PARTICIPATION_MODES = new Set(['off', 'manual', 'automatic'])

function memoryComponentId(value: string | undefined, fallback: string, label: string): string {
  const id = optionalText(value) ?? fallback
  if (!MEMORY_COMPONENT_ID.test(id)) throw new Error(`dsh-tingfeng: ${label} must match [a-z][a-z0-9-]{0,127}`)
  return id
}

function resolveMemoryTopology(value: MemoryTopologyConfig | undefined): SharedResolvedConfig['memoryTopology'] {
  const defaults: NonNullable<MemoryTopologyConfig['layers']> = {
    runtime: {},
    documents: {},
    'memory-spaces': {},
  }
  const candidates = { ...defaults, ...value?.layers }
  const entries = Object.entries(candidates)
  if (entries.length > 64) throw new Error('dsh-tingfeng: memory topology accepts at most 64 layers')
  const layers = Object.fromEntries(entries.map(([rawId, candidate]) => {
    const id = memoryComponentId(rawId, rawId, 'memory layer id')
    const participation = {
      recall: candidate?.participation?.recall ?? 'automatic',
      write: candidate?.participation?.write ?? 'automatic',
      projection: candidate?.participation?.projection ?? 'automatic',
      maintenance: candidate?.participation?.maintenance ?? 'automatic',
    }
    for (const [channel, mode] of Object.entries(participation)) {
      if (!MEMORY_PARTICIPATION_MODES.has(mode)) throw new Error(`dsh-tingfeng: unsupported ${channel} participation mode: ${String(mode)}`)
    }
    const adapterIds = [...new Set(candidate?.adapterIds?.map(adapterId => memoryComponentId(adapterId, adapterId, 'memory adapter id')) ?? [])]
    return [id, { enabled: candidate?.enabled ?? true, participation, adapterIds }]
  }))
  return {
    id: memoryComponentId(value?.id, 'default-three-tier', 'memory topology id'),
    strategyId: memoryComponentId(value?.strategyId, 'default-three-tier', 'memory strategy id'),
    layers,
  }
}

let legacyStorageWarned = false
function warnLegacyStorageOnce(): void {
  if (legacyStorageWarned) return
  legacyStorageWarned = true
  console.warn('[dsh-tingfeng] Deprecated storageScope/customPacks settings are ignored in 3.0; using the single global memory library.')
}

export function resolveConfig(config: Config = {}): ResolvedConfig {
  if (config.memoryView !== undefined) validateMemoryViewPreferences(config.memoryView)
  const cliPath = optionalText(config.cliPath)
  const dataDir = optionalText(config.dataDir)
  const store = optionalText(config.store)
  if (config.storageScope !== undefined && !['global', 'workspace', 'workspaces', 'custom'].includes(config.storageScope)) {
    throw new Error(`dsh-tingfeng: unsupported storageScope: ${String(config.storageScope)}`)
  }
  if (config.storageScope !== undefined && config.storageScope !== 'global' || config.customPacks !== undefined && config.customPacks.length > 0) warnLegacyStorageOnce()
  if (dataDir !== undefined) {
    if (dataDir.includes('\0')) throw new Error('dsh-tingfeng: dataDir must not contain a null byte')
    if (dataDir !== '~' && !dataDir.startsWith('~/') && !isAbsolute(dataDir)) throw new Error('dsh-tingfeng: dataDir must be an absolute path or start with ~/')
  }
  const runtimeUserScope = config.runtimeUserScope ?? 'storage'
  if (runtimeUserScope !== 'storage' && runtimeUserScope !== 'global') throw new Error(`dsh-tingfeng: unsupported Runtime USER.md scope: ${String(runtimeUserScope)}`)

  if (store !== undefined && !MEMORY_SPACE_ID_PATTERN.test(store)) {
    throw new Error('dsh-tingfeng: store must match [a-zA-Z0-9][a-zA-Z0-9_-]*')
  }
  return {
    storageScope: 'global',
    runtimeUserScope,
    ...(cliPath === undefined ? {} : { cliPath }),
    ...(dataDir === undefined ? {} : { dataDir }),
    ...(store === undefined ? {} : { store }),
    excludedWorkspaces: [...new Set((config.excludedWorkspaces ?? []).map(path => path.trim()).filter(Boolean))],
    timeoutMs: config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    defaultRecallLimit: config.defaultRecallLimit ?? DEFAULT_RECALL_LIMIT,
    runtimeMemory: resolveRuntimeMemory(config.runtimeMemory),
    embedding: resolveEmbedding(config.embedding),
    memoryTopology: resolveMemoryTopology(config.memoryTopology),
    recallQuality: resolveRecallQuality(config.recallQuality),
    retrieval: resolveRetrieval(config.retrieval),
    routingGuidance: config.routingGuidance ?? true,
    displayMode: normalizeDisplayMode(config.displayMode),
    tabEnabled: config.tabEnabled ?? true,
    writeEnabled: config.writeEnabled ?? true,
    remoteAccess: config.remoteAccess ?? 'read-only',
    lifecycleEnabled: config.lifecycleEnabled ?? true,
    recallMode: config.recallMode ?? 'guided',
    writebackMode: config.writebackMode ?? 'guided',
    cliFallback: { enabled: config.cliFallback?.enabled ?? true, commandPath: config.cliFallback?.commandPath?.trim() ?? '' },
    conversationInteraction: {
      turnBar: config.conversationInteraction?.turnBar ?? true,
      saveAction: config.conversationInteraction?.saveAction ?? true,
    },
    persistenceStrategy: resolvePersistenceStrategy(config.persistenceStrategy),
    taskAgentModel: resolveTaskAgentModel(config.taskAgentModel),
    shortIds: resolveShortIds(config.shortIds),
    indexSync: resolveIndexSync(config.indexSync),
    confirmMemoryWrites: config.confirmMemoryWrites === true,
    skillGate: {
      enabled: config.skillGate?.enabled === true,
      instruction: (config.skillGate?.instruction ?? '').trim(),
    },
  }
}
