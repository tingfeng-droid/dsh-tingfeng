import type { MnemonEmbeddingProtocol, ResolvedMnemonEmbeddingConfig } from './contracts.ts'

export interface CloudEmbeddingOptions {
  config: ResolvedMnemonEmbeddingConfig
  fetch?: typeof fetch
  now?: () => number
}

const SECRET_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/\bBearer\s+[A-Za-z0-9._~+/-]+=*/giu, 'Bearer [redacted]'],
  [/\b(?:sk|pk|rk)-[A-Za-z0-9._-]{8,}\b/gu, '[redacted]'],
  [/\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{8,}\b/gu, '[redacted]'],
  [/\bAKIA[0-9A-Z]{16}\b/gu, '[redacted]'],
  [/\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret)\s*[:=]\s*["']?[A-Za-z0-9._~+/-]{6,}/giu, '[redacted]'],
]

/** Remove common API key/token shapes and the configured key before cloud embedding text leaves the host. */
export function redactSensitiveText(text: string, apiKey = ''): string {
  let result = apiKey.trim() === '' ? text : text.replaceAll(apiKey, '[redacted]')
  for (const [pattern, replacement] of SECRET_PATTERNS) result = result.replace(pattern, replacement)
  return result
}

function endpointFor(endpoint: string, suffix: string): string {
  const base = endpoint.replace(/\/+$/u, '')
  return base.endsWith(suffix) ? base : `${base}${suffix}`
}

function parseVectors(payload: unknown, protocol: MnemonEmbeddingProtocol, count: number): number[][] | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined
  const value = payload as Record<string, unknown>
  let raw: unknown
  if (Array.isArray(value.embeddings)) raw = value.embeddings
  else if (Array.isArray(value.data)) raw = value.data.map(entry => typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>).embedding : undefined)
  else if (protocol === 'ollama' && Array.isArray(value.embedding) && count === 1) raw = [value.embedding]
  if (!Array.isArray(raw) || raw.length !== count) return undefined
  const vectors: number[][] = []
  for (const entry of raw) {
    if (!Array.isArray(entry) || entry.length === 0) return undefined
    const vector = entry.map(Number)
    if (!vector.every(Number.isFinite)) return undefined
    vectors.push(vector)
  }
  return vectors
}

function cosine(left: readonly number[], right: readonly number[]): number {
  let dot = 0
  let leftNorm = 0
  let rightNorm = 0
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index]! * right[index]!
    leftNorm += left[index]! * left[index]!
    rightNorm += right[index]! * right[index]!
  }
  if (leftNorm === 0 || rightNorm === 0) return 0
  return dot / Math.sqrt(leftNorm * rightNorm)
}

/**
 * Optional cloud embedding client, off by default. It never throws to callers:
 * failures open a cooldown circuit and return undefined so retrieval fails open
 * to the P2 local fusion order. No vector files are created; vectors live only
 * for the lifetime of one request.
 */
export class CloudEmbeddingClient {
  private readonly config: ResolvedMnemonEmbeddingConfig
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private circuitOpenUntil = -1
  private failureReason: string | undefined

  constructor(options: CloudEmbeddingOptions) {
    this.config = options.config
    this.fetchImpl = options.fetch ?? fetch
    this.now = options.now ?? (() => Date.now())
  }

  /** Configured means enabled with a non-empty model; an empty model fails open to lexical fusion. */
  configured(): boolean {
    return this.config.enabled && this.config.model.trim() !== '' && this.config.endpoint.trim() !== ''
  }

  /** Safe diagnostics: never includes API keys or sensitive request text. */
  diagnostics(): { configured: boolean; circuitOpen: boolean; failure?: string } {
    return {
      configured: this.configured(),
      circuitOpen: this.now() < this.circuitOpenUntil,
      ...(this.failureReason === undefined ? {} : { failure: this.failureReason }),
    }
  }

  private openCircuit(reason: string): void {
    this.failureReason = reason
    this.circuitOpenUntil = this.now() + this.config.circuitCooldownMs
  }

  private async request(texts: readonly string[]): Promise<number[][] | undefined> {
    if (!this.configured()) return undefined
    if (this.now() < this.circuitOpenUntil) return undefined
    const protocol = this.config.protocol
    const ollama = protocol === 'ollama'
    const url = ollama ? endpointFor(this.config.endpoint, '/api/embed') : endpointFor(this.config.endpoint, '/embeddings')
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (!ollama && this.config.apiKey !== '') headers.authorization = `Bearer ${this.config.apiKey}`
    if (ollama && this.config.apiKey !== '') headers.authorization = `Bearer ${this.config.apiKey}`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs)
    try {
      const response = await this.fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(ollama ? { model: this.config.model, input: texts } : { model: this.config.model, input: texts }),
        signal: controller.signal,
      })
      if (!response.ok) {
        this.openCircuit(`http-${response.status}`)
        return undefined
      }
      const payload = await response.json() as unknown
      const vectors = parseVectors(payload, protocol, texts.length)
      if (vectors === undefined) {
        this.openCircuit('invalid-response')
        return undefined
      }
      const dimension = vectors[0]!.length
      if (vectors.some(vector => vector.length !== dimension)) {
        this.openCircuit('dimension-mismatch')
        return undefined
      }
      this.failureReason = undefined
      return vectors
    } catch (error) {
      const name = error instanceof Error ? error.name : ''
      this.openCircuit(name === 'AbortError' ? 'timeout' : 'network-error')
      return undefined
    } finally {
      clearTimeout(timer)
    }
  }

  /** Return items reordered by cloud cosine similarity, or undefined on skip/failure. */
  async rerank<T>(query: string, items: readonly T[], text: (item: T) => string): Promise<T[] | undefined> {
    if (!this.configured() || items.length === 0) return undefined
    const texts = [redactSensitiveText(query, this.config.apiKey), ...items.map(item => redactSensitiveText(text(item), this.config.apiKey))]
    const vectors = await this.request(texts)
    if (vectors === undefined) return undefined
    const queryVector = vectors[0]!
    const scored = items.map((item, index) => ({ item, index, score: cosine(queryVector, vectors[index + 1]!) }))
    scored.sort((left, right) => right.score - left.score || left.index - right.index)
    return scored.map(entry => entry.item)
  }
}

export { cosine as cosineSimilarity }
