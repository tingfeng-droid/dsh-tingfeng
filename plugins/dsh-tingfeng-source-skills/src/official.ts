import data from '../market/official.json' with { type: 'json' }
import type { MarketItem } from './service.ts'
export function officialCatalog(): MarketItem[] {
  const list: unknown[] = Array.isArray(data) ? data : Array.isArray((data as any).skills) ? (data as any).skills : []
  return list.flatMap((value, i) => {
    if (!value || typeof value !== 'object') return []
    const v = value as Record<string, unknown>, src = (v.source && typeof v.source === 'object' ? v.source : v) as Record<string, unknown>
    const name = String(v.name ?? ''); if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(name)) return []
    let repository = String(src.repo ?? src.repository ?? v.repository ?? '')
    if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository)) repository = 'https://github.com/' + repository
    if (!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository)) return []
    const d = v.description as any
    const description = typeof d === 'string' ? d : String(d?.['zh-CN'] ?? d?.en ?? '')
    const path = String(src.path ?? '').replace(/^[\\/]+|[\\/]+$/gu, '')
    const url = String(v.homepage ?? src.url ?? '')
    return [{ id: String(v.id ?? ('official-' + i)),name,description,repository,path,ref:String(src.ref ?? 'main'),tags:Array.isArray(v.tags)?v.tags.filter(t=>typeof t==='string') as string[]:[],source:url.includes('github.com/') ? (url.match(/github\.com\/([^\/]+\/[^\/]+)/u)?.[1] ?? repository.replace('https://github.com/','')) : repository.replace('https://github.com/','') }]
  })
}
