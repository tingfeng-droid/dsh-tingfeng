import data from '../market/official.json' with { type: 'json' }
import type { MarketItem } from './data.ts'

/** One curated entry from the shipped `market/official.json`: a public GitHub repository and the skill folder inside it. */
export function officialCatalog(): MarketItem[] {
  const raw: unknown = data
  const record = raw !== null && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const list: unknown[] = Array.isArray(raw) ? raw : Array.isArray(record.skills) ? record.skills : []
  return list.flatMap((value, i) => {
    if (!value || typeof value !== 'object') return []
    const v = value as Record<string, unknown>
    const src = (v.source && typeof v.source === 'object' ? v.source : v) as Record<string, unknown>
    const name = String(v.name ?? '')
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(name)) return []
    let repository = String(src.repo ?? src.repository ?? v.repository ?? '')
    if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository)) repository = 'https://github.com/' + repository
    if (!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository)) return []
    const d = v.description as unknown
    const description = typeof d === 'string' ? d : String((d as Record<string, unknown> | undefined)?.['zh-CN'] ?? (d as Record<string, unknown> | undefined)?.en ?? '')
    const path = String(src.path ?? '').replace(/^[\\/]+|[\\/]+$/gu, '')
    const title = v.title as unknown
    const display = typeof title === 'string' ? title : String((title as Record<string, unknown> | undefined)?.['zh-CN'] ?? (title as Record<string, unknown> | undefined)?.en ?? '')
    const url = String(v.homepage ?? src.url ?? '')
    return [{
      id: String(v.id ?? ('official-' + i)),
      name,
      description,
      ...(display === '' ? {} : { title: display }),
      repository,
      path,
      ref: String(src.ref ?? 'main'),
      tags: Array.isArray(v.tags) ? v.tags.filter((t): t is string => typeof t === 'string') : [],
      source: url.includes('github.com/')
        ? (url.match(/github\.com\/([^/]+\/[^/]+)/u)?.[1] ?? repository.replace('https://github.com/', ''))
        : repository.replace('https://github.com/', ''),
    } as MarketItem]
  })
}
