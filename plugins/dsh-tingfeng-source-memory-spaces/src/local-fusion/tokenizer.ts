/**
 * Deterministic query/document tokenization for the local FTS5 sidecar.
 *
 * - Han runs: sliding bigrams (a 2-character run stays one token; a 1-character
 *   run is kept as a single-character token).
 * - Non-Han identifiers: lowercase runs keeping common `._-` joins as one
 *   compound token (`config.js`, `dsh-yuanji`) plus their sub-parts, so both
 *   the exact identifier and a partial word match.
 * - Punctuation is dropped, replaced by token boundaries.
 */

const SEGMENT_PATTERN = /\p{Script=Han}+|[^\s\p{Script=Han}]+/gu
const HAN_ONLY = /^\p{Script=Han}+$/u
const IDENTIFIER_PATTERN = /[\p{L}\p{N}]+(?:[._-][\p{L}\p{N}]+)*/gu
const IDENTIFIER_PART = /[._-]+/u
// Symbol-bearing code terms such as C++, C# or F# must not be reduced to their
// leading letter for FTS lexical matching; they use a case-sensitive verbatim route instead.
const RISKY_TERM_PATTERN = /[A-Za-z][A-Za-z0-9]*(?:[+#][A-Za-z0-9]*)+/gu

function hanTokens(run: string): string[] {
  const characters = [...run]
  if (characters.length === 1) return [characters[0]!]
  if (characters.length === 2) return [characters.join('')]
  const tokens: string[] = []
  for (let index = 0; index + 1 < characters.length; index += 1) tokens.push(characters[index]! + characters[index + 1]!)
  return tokens
}

function nonHanTokens(run: string): string[] {
  const tokens: string[] = []
  for (const match of run.matchAll(IDENTIFIER_PATTERN)) {
    const compound = match[0]!
    tokens.push(compound)
    if (IDENTIFIER_PART.test(compound)) {
      for (const part of compound.split(IDENTIFIER_PART)) if (part !== '') tokens.push(part)
    }
  }
  return tokens
}

/** Tokens of a document or query, in first-seen order, without duplicates. */
export function tokenizeText(input: string): string[] {
  const text = input.normalize('NFKC').toLowerCase()
  const seen = new Set<string>()
  const tokens: string[] = []
  const push = (token: string): void => {
    if (token === '' || seen.has(token)) return
    seen.add(token)
    tokens.push(token)
  }
  // Strip symbol-bearing terms before segmentation so `C++`/`C#` never degrade to `c`.
  const withoutRisky = text.replace(RISKY_TERM_PATTERN, ' ')
  for (const match of withoutRisky.matchAll(SEGMENT_PATTERN)) {
    const segment = match[0]!
    if (HAN_ONLY.test(segment)) for (const token of hanTokens(segment)) push(token)
    else for (const token of nonHanTokens(segment)) push(token)
  }
  return tokens
}

/** Indexed token string for FTS5 (`unicode61` tokenizer splits on the spaces). */
export function indexTokens(tokens: readonly string[]): string {
  return tokens.join(' ')
}

/** Quote a token as an FTS5 string; tokens are escaped defensively. */
export function quoteFtsToken(token: string): string {
  return `"${token.replaceAll('"', '""')}"`
}

export function matchAllQuery(tokens: readonly string[]): string | undefined {
  if (tokens.length === 0) return undefined
  return tokens.map(quoteFtsToken).join(' AND ')
}

export function matchAnyQuery(tokens: readonly string[]): string | undefined {
  if (tokens.length === 0) return undefined
  return tokens.map(quoteFtsToken).join(' OR ')
}

const QUOTED_TERM = /["“”‘’']([^"“”‘’']{1,60})["“”‘’']/gu
const LATIN_TERM = /[A-Za-z][A-Za-z0-9._-]{1,39}/gu
const HAN_TERM = /\p{Script=Han}{2,10}/gu
const WORD_TERM = /[\p{L}\p{N}]+(?:[._-][\p{L}\p{N}]+)*/gu

/** Case-preserving symbol-bearing terms (`C++`, `C#`, `F#`) for verbatim matching. */
export function extractRiskyTerms(query: string): string[] {
  const text = query.normalize('NFKC')
  const seen = new Set<string>()
  const terms: string[] = []
  for (const match of text.matchAll(RISKY_TERM_PATTERN)) {
    const term = match[0]!
    if (seen.has(term)) continue
    seen.add(term)
    terms.push(term)
  }
  return terms.slice(0, 24)
}

/**
 * High-information terms for the exact tag/entity route: quoted phrases,
 * Latin/code identifiers, and concise Han terms (longer Han runs also yield
 * their bigrams so a compound query term still matches a shorter tag).
 */
export function extractExactTerms(query: string): string[] {
  const text = query.normalize('NFKC')
  const seen = new Set<string>()
  const terms: string[] = []
  const push = (raw: string): void => {
    const term = raw.trim().toLowerCase()
    if (term.length < 2 || term.length > 40) return
    if (term.includes('"') || term.includes('\\')) return
    if (seen.has(term)) return
    seen.add(term)
    terms.push(term)
  }
  for (const match of text.matchAll(QUOTED_TERM)) push(match[1]!)
  for (const match of text.matchAll(LATIN_TERM)) push(match[0]!)
  // Mixed Han/Latin identifiers such as `门店SOP` stay one exact term; their
  // parts are also emitted below for shorter tags.
  for (const match of text.matchAll(WORD_TERM)) push(match[0]!)
  for (const match of text.matchAll(HAN_TERM)) {
    const run = match[0]!
    push(run)
    const characters = [...run]
    if (characters.length > 2) {
      for (let index = 0; index + 1 < characters.length; index += 1) push(characters[index]! + characters[index + 1]!)
    }
  }
  return terms.slice(0, 24)
}

/** Normalize a tag/entity value for exact comparison. */
export function normalizeTerm(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase()
}

/** Token set for near-duplicate comparison (Jaccard). */
export function tokenSet(content: string): Set<string> {
  return new Set(tokenizeText(content))
}

export function jaccard(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  if (left.size === 0 || right.size === 0) return 0
  let shared = 0
  for (const token of left) if (right.has(token)) shared += 1
  return shared / (left.size + right.size - shared)
}
