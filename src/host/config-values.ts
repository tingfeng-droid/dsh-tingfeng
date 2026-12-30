import { resolveRecallQuality } from 'dsh-tingfeng-source-memory-spaces'
import { RUNTIME_MEMORY_LIMIT_MAX_BYTES, RUNTIME_MEMORY_LIMITS } from 'dsh-tingfeng-source-runtime/contracts'

// The Runtime Source's own defaults and ceiling for its two files, which these settings configure.
export const DEFAULT_RUNTIME_MEMORY_LIMIT_BYTES = RUNTIME_MEMORY_LIMITS.memory
export const DEFAULT_RUNTIME_USER_LIMIT_BYTES = RUNTIME_MEMORY_LIMITS.user
export const MAX_RUNTIME_MEMORY_LIMIT_BYTES = RUNTIME_MEMORY_LIMIT_MAX_BYTES
export const DEFAULT_RUNTIME_MAINTENANCE_MAX_TOKENS = 8_192
export const MAX_RUNTIME_MAINTENANCE_MAX_TOKENS = 1_000_000
export { DEFAULT_EMBEDDING_ENDPOINT, DEFAULT_EMBEDDING_MODEL, DEFAULT_EMBEDDING_PROTOCOL, DEFAULT_EMBEDDING_TIMEOUT_MS, DEFAULT_EMBEDDING_CIRCUIT_COOLDOWN_MS, MNEMON_EMBEDDING_PROTOCOLS } from 'dsh-tingfeng-source-memory-spaces/contracts'

export const DEFAULT_TIMEOUT_MS = 10_000
export const DEFAULT_RECALL_LIMIT = 10
const recallDefaults = resolveRecallQuality(undefined)
export const DEFAULT_RECALL_QUALITY_POLICY = recallDefaults.policy
export const DEFAULT_RECALL_LOW_SCORE_THRESHOLD = recallDefaults.lowScoreThreshold
export const DEFAULT_RECALL_HIGH_SCORE_THRESHOLD = recallDefaults.highScoreThreshold
export const DEFAULT_RECALL_CANDIDATE_MULTIPLIER = recallDefaults.candidateMultiplier
export const DEFAULT_RECALL_MAX_MEDIUM_RESULTS = recallDefaults.maxMediumResults
export const DEFAULT_RECALL_MAX_RANKED_RESULTS = recallDefaults.maxRankedResults
export const DEFAULT_RECALL_MAX_UNKNOWN_RESULTS = recallDefaults.maxUnknownResults

import { resolveRetrieval } from 'dsh-tingfeng-source-memory-spaces'
const retrievalDefaults = resolveRetrieval(undefined)
export const DEFAULT_RETRIEVAL_MAX_CONCURRENT_READS = retrievalDefaults.maxConcurrentReads
export const DEFAULT_RETRIEVAL_BRIEF_EXCERPT_CHARS = retrievalDefaults.briefExcerptChars
export const DEFAULT_RETRIEVAL_YUANJI_HINT_MIN_SCORE = retrievalDefaults.yuanjiHintMinScore
export const DEFAULT_LOCAL_FUSION_ENABLED = retrievalDefaults.localFusion.enabled
export const DEFAULT_LOCAL_FUSION_SYNC_INTERVAL_MS = retrievalDefaults.localFusion.syncIntervalMs
export const DEFAULT_LOCAL_FUSION_TOP_K = retrievalDefaults.localFusion.topK
export const DEFAULT_LOCAL_FUSION_RRF_K = retrievalDefaults.localFusion.rrfK
export const DEFAULT_LOCAL_FUSION_WEIGHTS = retrievalDefaults.localFusion.weights
export const DEFAULT_LOCAL_FUSION_LINK_DISCOUNT = retrievalDefaults.localFusion.linkDiscount
export const DEFAULT_LOCAL_FUSION_MMR_THRESHOLD = retrievalDefaults.localFusion.mmrThreshold
export const DEFAULT_LOCAL_FUSION_IMPORTANCE_WEIGHT = retrievalDefaults.localFusion.importanceWeight
