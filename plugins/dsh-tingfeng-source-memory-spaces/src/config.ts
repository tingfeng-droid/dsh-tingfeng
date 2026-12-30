import z from '@deepseek-ai/schemastery'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import type { MemoryPersistenceStrategy, ResolvedMemoryPersistenceStrategy, MemoryPlacementCapability, MemoryPlacementPreference, MemoryProviderId, MemoryProviderConnection, MnemonEmbeddingConfig, ResolvedMnemonEmbeddingConfig, RecallQualityConfig, ResolvedRecallQualityConfig, RetrievalConfig, ResolvedRetrievalConfig } from './contracts.ts'
import { DEFAULT_EMBEDDING_CIRCUIT_COOLDOWN_MS, DEFAULT_EMBEDDING_ENDPOINT, DEFAULT_EMBEDDING_MODEL, DEFAULT_EMBEDDING_PROTOCOL, DEFAULT_EMBEDDING_TIMEOUT_MS, MEMORY_PLACEMENT_CAPABILITIES, MEMORY_SPACE_ID_PATTERN, MNEMON_EMBEDDING_PROTOCOLS, NATIVE_PROVIDER_ID } from './contracts.ts'
import { DEFAULT_TIMEOUT_MS, DEFAULT_RECALL_LIMIT, DEFAULT_RECALL_QUALITY_POLICY, DEFAULT_RECALL_LOW_SCORE_THRESHOLD, DEFAULT_RECALL_HIGH_SCORE_THRESHOLD, DEFAULT_RECALL_CANDIDATE_MULTIPLIER, DEFAULT_RECALL_MAX_MEDIUM_RESULTS, DEFAULT_RECALL_MAX_RANKED_RESULTS, DEFAULT_RECALL_MAX_UNKNOWN_RESULTS, DEFAULT_RETRIEVAL_MAX_CONCURRENT_READS, DEFAULT_RETRIEVAL_BRIEF_EXCERPT_CHARS, DEFAULT_RETRIEVAL_YUANJI_HINT_MIN_SCORE, DEFAULT_LOCAL_FUSION_SYNC_INTERVAL_MS, DEFAULT_LOCAL_FUSION_TOP_K, DEFAULT_LOCAL_FUSION_RRF_K, DEFAULT_LOCAL_FUSION_LINK_DISCOUNT, DEFAULT_LOCAL_FUSION_MMR_THRESHOLD, DEFAULT_LOCAL_FUSION_IMPORTANCE_WEIGHT, DEFAULT_LOCAL_FUSION_WEIGHTS } from './defaults.ts'

export interface MemorySpacesConfig {
  dataDir?: string
  cliPath?: string
  store?: string
  timeoutMs?: number
  defaultRecallLimit?: number
  writeEnabled?: boolean
  embedding?: MnemonEmbeddingConfig
  recallQuality?: RecallQualityConfig
  retrieval?: RetrievalConfig
  persistenceStrategy?: MemoryPersistenceStrategy
}

export interface ResolvedMemorySpacesConfig {
  storageScope: 'global' | 'workspace' | 'custom'
  dataDir?: string
  cliPath?: string
  store?: string
  timeoutMs: number
  defaultRecallLimit: number
  writeEnabled: boolean
  embedding: ResolvedMnemonEmbeddingConfig
  recallQuality: ResolvedRecallQualityConfig
  retrieval: ResolvedRetrievalConfig
  persistenceStrategy: ResolvedMemoryPersistenceStrategy
}

export const MemorySpacesConfig = z.object({
  dataDir: z.string(), cliPath: z.string(), store: z.string(),
  // The Starter's settings take 100–120,000 ms for the same value. One range for both is on the
  // roadmap; until then each keeps its own, so that stored values validate as they did.
  timeoutMs: z.number().step(1).min(1).max(600_000),
  defaultRecallLimit: z.number().step(1).min(1).max(50),
  writeEnabled: z.boolean(), embedding: z.any(), recallQuality: z.any(), retrieval: z.any(), persistenceStrategy: z.any(),
}) as unknown as z<MemorySpacesConfig>

function optionalText(value: string | undefined): string | undefined { return value?.trim() || undefined }
const MEMORY_PROVIDER_ID = /^[a-z][a-z0-9-]{0,127}$/u
const MEMORY_PLACEMENT_CAPABILITY_SET = new Set<string>(MEMORY_PLACEMENT_CAPABILITIES)
const MEMORY_PLACEMENT_PREFERENCE_SET = new Set(['balanced', 'local-first', 'shared-first'])
export function resolvePersistenceStrategy(value: MemoryPersistenceStrategy | undefined): ResolvedMemorySpacesConfig['persistenceStrategy'] {
  const mode = value?.mode ?? 'manual'
  if (mode !== 'manual' && mode !== 'automatic') throw new Error(`dsh-tingfeng: unsupported persistence strategy mode: ${String(mode)}`)
  const providerId = value?.providerId ?? NATIVE_PROVIDER_ID
  if (!MEMORY_PROVIDER_ID.test(providerId)) throw new Error(`dsh-tingfeng: invalid persistence strategy provider: ${String(providerId)}`)
  const prompt = value?.prompt?.trim() ?? ''
  if (prompt.length > 4000) throw new Error('dsh-tingfeng: persistence strategy prompt is too long (max 4000 characters)')
  const configuredProviderIds = value?.rules?.allowedProviderIds
  const allowedProviderIds = [...new Set(configuredProviderIds === undefined || (configuredProviderIds.length === 0 && mode === 'manual') ? [NATIVE_PROVIDER_ID] : configuredProviderIds)]
  if (allowedProviderIds.length === 0) throw new Error('dsh-tingfeng: persistence strategy requires at least one allowed provider')
  for (const id of allowedProviderIds) if (!MEMORY_PROVIDER_ID.test(id)) throw new Error(`dsh-tingfeng: invalid persistence strategy provider: ${String(id)}`)
  const dataBoundary = value?.rules?.dataBoundary ?? 'allow-remote'
  if (dataBoundary !== 'allow-remote' && dataBoundary !== 'local-only') throw new Error(`dsh-tingfeng: unsupported persistence data boundary: ${String(dataBoundary)}`)
  const requiredCapabilities = [...new Set(value?.rules?.requiredCapabilities ?? [])]
  for (const capability of requiredCapabilities) if (!MEMORY_PLACEMENT_CAPABILITY_SET.has(capability)) throw new Error(`dsh-tingfeng: unsupported persistence capability: ${String(capability)}`)
  const preference = value?.rules?.preference ?? 'balanced'
  if (!MEMORY_PLACEMENT_PREFERENCE_SET.has(preference)) throw new Error(`dsh-tingfeng: unsupported persistence preference: ${String(preference)}`)
  const providerConnections = Object.fromEntries(Object.entries(value?.providerConnections ?? {}).flatMap(([id, connection]) => {
    if (!MEMORY_PROVIDER_ID.test(id) || connection === undefined) return []
    const normalized = Object.fromEntries(Object.entries(connection).filter((entry): entry is [string, string | number | boolean] => ['string', 'number', 'boolean'].includes(typeof entry[1])))
    return [[id, normalized]]
  })) as Partial<Record<MemoryProviderId, MemoryProviderConnection>>
  return {
    mode,
    providerId,
    ...(value?.providerId === undefined ? { providerDefaulted: true as const } : {}),
    prompt,
    rules: {
      allowedProviderIds: allowedProviderIds as MemoryProviderId[],
      dataBoundary,
      requiredCapabilities: requiredCapabilities as MemoryPlacementCapability[],
      preference: preference as MemoryPlacementPreference,
    },
    providerConnections,
  }
}

export function resolveEmbedding(value: MemorySpacesConfig['embedding']): ResolvedMemorySpacesConfig['embedding'] {
  const endpoint = optionalText(value?.endpoint) ?? DEFAULT_EMBEDDING_ENDPOINT
  if (endpoint.length > 2048) throw new Error('dsh-tingfeng: embedding endpoint is too long')
  let parsed: URL
  try {
    parsed = new URL(endpoint)
  } catch {
    throw new Error('dsh-tingfeng: embedding endpoint must be an absolute HTTP or HTTPS URL')
  }
  if (!['http:', 'https:'].includes(parsed.protocol)
    || parsed.username !== '' || parsed.password !== ''
    || endpoint.includes('?') || endpoint.includes('#')) {
    throw new Error('dsh-tingfeng: embedding endpoint must be an absolute HTTP or HTTPS URL without credentials, query, or fragment')
  }
  const normalizedEndpoint = endpoint.replace(/\/+$/u, '')
  const model = optionalText(value?.model) ?? DEFAULT_EMBEDDING_MODEL
  if (model.length > 200 || /[\u0000-\u001f\u007f]/u.test(model)) throw new Error('dsh-tingfeng: embedding model must contain 0..200 characters without control characters')
  const apiKey = optionalText(value?.apiKey) ?? ''
  if (apiKey.length > 2048 || /[\u0000-\u001f\u007f]/u.test(apiKey)) throw new Error('dsh-tingfeng: embedding API key must contain 0..2048 characters without control characters')
  const protocol = value?.protocol ?? DEFAULT_EMBEDDING_PROTOCOL
  if (!MNEMON_EMBEDDING_PROTOCOLS.includes(protocol)) throw new Error(`dsh-tingfeng: unsupported embedding protocol: ${String(protocol)}`)
  const timeoutMs = value?.timeoutMs ?? DEFAULT_EMBEDDING_TIMEOUT_MS
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) throw new Error('dsh-tingfeng: embedding timeoutMs must be an integer within 1..120000')
  const circuitCooldownMs = value?.circuitCooldownMs ?? DEFAULT_EMBEDDING_CIRCUIT_COOLDOWN_MS
  if (!Number.isInteger(circuitCooldownMs) || circuitCooldownMs < 0 || circuitCooldownMs > 3_600_000) throw new Error('dsh-tingfeng: embedding circuitCooldownMs must be an integer within 0..3600000')
  return { enabled: value?.enabled === true, endpoint: normalizedEndpoint, model, apiKey, protocol, timeoutMs, circuitCooldownMs }
}

export function resolveRecallQuality(value: RecallQualityConfig | undefined): ResolvedMemorySpacesConfig['recallQuality'] {
  const policy = optionalText(value?.policy) ?? DEFAULT_RECALL_QUALITY_POLICY
  if (!/^[a-z][a-z0-9-]{0,63}$/u.test(policy)) throw new Error('dsh-tingfeng: recall quality policy id must match [a-z][a-z0-9-]{0,63}')
  const lowScoreThreshold = value?.lowScoreThreshold ?? DEFAULT_RECALL_LOW_SCORE_THRESHOLD
  const highScoreThreshold = value?.highScoreThreshold ?? DEFAULT_RECALL_HIGH_SCORE_THRESHOLD
  const candidateMultiplier = value?.candidateMultiplier ?? DEFAULT_RECALL_CANDIDATE_MULTIPLIER
  const maxMediumResults = value?.maxMediumResults ?? DEFAULT_RECALL_MAX_MEDIUM_RESULTS
  const maxRankedResults = value?.maxRankedResults ?? DEFAULT_RECALL_MAX_RANKED_RESULTS
  const maxUnknownResults = value?.maxUnknownResults ?? DEFAULT_RECALL_MAX_UNKNOWN_RESULTS
  if (!Number.isFinite(lowScoreThreshold) || lowScoreThreshold < 0 || lowScoreThreshold > 1) throw new Error('dsh-tingfeng: recall low score threshold must be within 0..1')
  if (!Number.isFinite(highScoreThreshold) || highScoreThreshold < 0 || highScoreThreshold > 1) throw new Error('dsh-tingfeng: recall high score threshold must be within 0..1')
  if (lowScoreThreshold >= highScoreThreshold) throw new Error('dsh-tingfeng: recall low score threshold must be less than the high score threshold')
  if (!Number.isInteger(candidateMultiplier) || candidateMultiplier < 1 || candidateMultiplier > 5) throw new Error('dsh-tingfeng: recall candidate multiplier must be an integer within 1..5')
  if (!Number.isInteger(maxMediumResults) || maxMediumResults < 0 || maxMediumResults > 50) throw new Error('dsh-tingfeng: recall max medium results must be an integer within 0..50')
  if (!Number.isInteger(maxRankedResults) || maxRankedResults < 0 || maxRankedResults > 50) throw new Error('dsh-tingfeng: recall max ranked results must be an integer within 0..50')
  if (!Number.isInteger(maxUnknownResults) || maxUnknownResults < 0 || maxUnknownResults > 50) throw new Error('dsh-tingfeng: recall max unknown results must be an integer within 0..50')
  return { policy, lowScoreThreshold, highScoreThreshold, candidateMultiplier, maxMediumResults, maxRankedResults, maxUnknownResults }
}


export function resolveRetrieval(value: RetrievalConfig | undefined): ResolvedRetrievalConfig {
  const maxConcurrentReads = value?.maxConcurrentReads ?? DEFAULT_RETRIEVAL_MAX_CONCURRENT_READS
  const briefExcerptChars = value?.briefExcerptChars ?? DEFAULT_RETRIEVAL_BRIEF_EXCERPT_CHARS
  const yuanjiHintMinScore = value?.yuanjiHintMinScore ?? DEFAULT_RETRIEVAL_YUANJI_HINT_MIN_SCORE
  if (!Number.isInteger(maxConcurrentReads) || maxConcurrentReads < 1 || maxConcurrentReads > 32) throw new Error('dsh-tingfeng: retrieval maxConcurrentReads must be an integer within 1..32')
  if (!Number.isInteger(briefExcerptChars) || briefExcerptChars < 40 || briefExcerptChars > 2000) throw new Error('dsh-tingfeng: retrieval briefExcerptChars must be an integer within 40..2000')
  if (!Number.isFinite(yuanjiHintMinScore) || yuanjiHintMinScore < 0 || yuanjiHintMinScore > 1) throw new Error('dsh-tingfeng: retrieval yuanjiHintMinScore must be within 0..1')
  const fusion = value?.localFusion ?? {}
  const enabled = fusion.enabled ?? true
  const dbPathRaw = optionalText(fusion.dbPath) ?? ''
  const dbPath = dbPathRaw === '' ? '' : dbPathRaw === '~' ? homedir() : dbPathRaw.startsWith('~/') ? join(homedir(), dbPathRaw.slice(2)) : dbPathRaw
  if (dbPath !== '' && !isAbsolute(dbPath)) throw new Error('dsh-tingfeng: localFusion dbPath must be absolute or start with ~/')
  const syncIntervalMs = fusion.syncIntervalMs ?? DEFAULT_LOCAL_FUSION_SYNC_INTERVAL_MS
  if (!Number.isInteger(syncIntervalMs) || syncIntervalMs < 0 || syncIntervalMs > 3_600_000) throw new Error('dsh-tingfeng: localFusion syncIntervalMs must be an integer within 0..3600000')
  const topK = fusion.topK ?? DEFAULT_LOCAL_FUSION_TOP_K
  if (!Number.isInteger(topK) || topK < 1 || topK > 10) throw new Error('dsh-tingfeng: localFusion topK must be an integer within 1..10')
  const rrfK = fusion.rrfK ?? DEFAULT_LOCAL_FUSION_RRF_K
  if (!Number.isFinite(rrfK) || rrfK < 1 || rrfK > 1000) throw new Error('dsh-tingfeng: localFusion rrfK must be within 1..1000')
  const weight = (name: keyof typeof DEFAULT_LOCAL_FUSION_WEIGHTS, fallback: number): number => {
    const configured = fusion.weights?.[name] ?? fallback
    if (!Number.isFinite(configured) || configured < 0 || configured > 10) throw new Error(`dsh-tingfeng: localFusion weights.${name} must be within 0..10`)
    return configured
  }
  const weights = {
    lexical: weight('lexical', DEFAULT_LOCAL_FUSION_WEIGHTS.lexical),
    exact: weight('exact', DEFAULT_LOCAL_FUSION_WEIGHTS.exact),
    relation: weight('relation', DEFAULT_LOCAL_FUSION_WEIGHTS.relation),
    time: weight('time', DEFAULT_LOCAL_FUSION_WEIGHTS.time),
  }
  const linkDiscount = fusion.linkDiscount ?? DEFAULT_LOCAL_FUSION_LINK_DISCOUNT
  if (!Number.isFinite(linkDiscount) || linkDiscount < 0 || linkDiscount > 1) throw new Error('dsh-tingfeng: localFusion linkDiscount must be within 0..1')
  const mmrThreshold = fusion.mmrThreshold ?? DEFAULT_LOCAL_FUSION_MMR_THRESHOLD
  if (!Number.isFinite(mmrThreshold) || mmrThreshold < 0 || mmrThreshold > 1) throw new Error('dsh-tingfeng: localFusion mmrThreshold must be within 0..1')
  const importanceWeight = fusion.importanceWeight ?? DEFAULT_LOCAL_FUSION_IMPORTANCE_WEIGHT
  if (!Number.isFinite(importanceWeight) || importanceWeight < 0 || importanceWeight > 1) throw new Error('dsh-tingfeng: localFusion importanceWeight must be within 0..1')
  return { maxConcurrentReads, briefExcerptChars, yuanjiHintMinScore, localFusion: { enabled, dbPath, syncIntervalMs, topK, rrfK, weights, linkDiscount, mmrThreshold, importanceWeight } }
}


/** Capture only this Source's settings, with an instance-local default authority. */
export function resolveMemorySpacesConfig(value: MemorySpacesConfig = {}, sourceInstanceKey = 'standalone'): ResolvedMemorySpacesConfig {
  const config = MemorySpacesConfig(value)
  const requested = optionalText(config.dataDir)
  const dataDir = requested === undefined ? join(homedir(), '.mnemon', 'sources', encodeURIComponent(sourceInstanceKey))
    : requested === '~' ? homedir() : requested.startsWith('~/') ? join(homedir(), requested.slice(2)) : requested
  if (!isAbsolute(dataDir)) throw new Error('Memory Spaces dataDir must be absolute or start with ~/')
  const store = optionalText(config.store)
  if (store !== undefined && !MEMORY_SPACE_ID_PATTERN.test(store)) throw new Error('Memory Spaces store has an invalid identifier')
  const cliPath = optionalText(config.cliPath)
  return {
    storageScope: 'custom', dataDir,
    ...(cliPath === undefined ? {} : { cliPath }), ...(store === undefined ? {} : { store }),
    timeoutMs: config.timeoutMs ?? DEFAULT_TIMEOUT_MS, defaultRecallLimit: config.defaultRecallLimit ?? DEFAULT_RECALL_LIMIT,
    writeEnabled: config.writeEnabled ?? true,
    embedding: resolveEmbedding(config.embedding), recallQuality: resolveRecallQuality(config.recallQuality),
    retrieval: resolveRetrieval(config.retrieval),
    persistenceStrategy: resolvePersistenceStrategy(config.persistenceStrategy),
  }
}
