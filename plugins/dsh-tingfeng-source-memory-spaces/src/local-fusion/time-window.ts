/**
 * Deterministic local-time expression parser. It never reads the system clock
 * itself: callers pass `nowMs`, and all calendar math uses local time.
 */

export interface TimeWindow {
  label: string
  /** Inclusive epoch milliseconds. */
  startMs: number
  /** Exclusive epoch milliseconds. */
  endMs: number
}

const DAY_MS = 24 * 60 * 60 * 1000

function dayStart(year: number, monthIndex: number, day: number): number {
  return new Date(year, monthIndex, day).getTime()
}

function addDays(year: number, monthIndex: number, day: number, delta: number): number {
  return new Date(year, monthIndex, day + delta).getTime()
}

function validDate(year: number, monthIndex: number, day: number): boolean {
  const date = new Date(year, monthIndex, day)
  return date.getFullYear() === year && date.getMonth() === monthIndex && date.getDate() === day
}

function singleDay(label: string, year: number, monthIndex: number, day: number): TimeWindow | undefined {
  if (!validDate(year, monthIndex, day)) return undefined
  return { label, startMs: dayStart(year, monthIndex, day), endMs: dayStart(year, monthIndex, day + 1) }
}

function monthWindow(label: string, year: number, monthIndex: number): TimeWindow | undefined {
  if (monthIndex < 0 || monthIndex > 11) return undefined
  return { label, startMs: dayStart(year, monthIndex, 1), endMs: dayStart(year, monthIndex + 1, 1) }
}

const CHINESE_NUMERALS: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }

function parseCount(raw: string): number | undefined {
  if (/^\d+$/u.test(raw)) {
    const value = Number(raw)
    return Number.isInteger(value) && value > 0 && value <= 366 ? value : undefined
  }
  if (raw === '半') return undefined
  if (raw.length === 1 && CHINESE_NUMERALS[raw] !== undefined) return CHINESE_NUMERALS[raw]
  if (raw === '十一') return 11
  if (raw === '十二') return 12
  return undefined
}

/** Parse the first recognized time expression in `query`, or undefined. */
export function parseTimeWindow(query: string, nowMs: number): TimeWindow | undefined {
  const text = query.normalize('NFKC')
  const now = new Date(nowMs)
  const year = now.getFullYear()
  const month = now.getMonth()
  const date = now.getDate()

  const relativeDays = /(?:最近|近)\s*(\d+|[一二两三四五六七八九十]{1,2})\s*[天日]/u.exec(text)
  if (relativeDays !== null) {
    const count = parseCount(relativeDays[1]!)
    if (count === undefined) return undefined
    return { label: `近${count}天`, startMs: addDays(year, month, date, -(count - 1)), endMs: dayStart(year, month, date + 1) }
  }
  const daysAgo = /(\d+|[一二两三四五六七八九十]{1,2})\s*天前/u.exec(text)
  if (daysAgo !== null) {
    const count = parseCount(daysAgo[1]!)
    if (count === undefined) return undefined
    return singleDay(`${count}天前`, year, month, date - count)
  }
  if (/前天/u.test(text)) return singleDay('前天', year, month, date - 2)
  if (/昨天|昨日/u.test(text)) return singleDay('昨天', year, month, date - 1)
  if (/今天|今日/u.test(text)) return singleDay('今天', year, month, date)

  if (/上周|上个?星期|上星期/u.test(text)) {
    const weekday = (now.getDay() + 6) % 7 // Monday = 0
    const thisMonday = date - weekday
    return { label: '上周', startMs: addDays(year, month, thisMonday, -7), endMs: addDays(year, month, thisMonday, 0) }
  }
  if (/本周|这周|这星期|本星期/u.test(text)) {
    const weekday = (now.getDay() + 6) % 7
    const thisMonday = date - weekday
    return { label: '本周', startMs: addDays(year, month, thisMonday, 0), endMs: addDays(year, month, thisMonday, 7) }
  }
  if (/上个月|上月/u.test(text)) return monthWindow('上个月', month === 0 ? year - 1 : year, (month + 11) % 12)
  if (/这个月|本月/u.test(text)) return monthWindow('本月', year, month)

  const fullDate = /(\d{4})\s*[-/年]\s*(\d{1,2})\s*[-/月]\s*(\d{1,2})\s*[日号]?/u.exec(text)
  if (fullDate !== null) {
    const [y, m, d] = [Number(fullDate[1]), Number(fullDate[2]) - 1, Number(fullDate[3])]
    return singleDay(fullDate[0], y, m, d)
  }
  const fullMonth = /(\d{4})\s*[-/年]\s*(\d{1,2})\s*月?/u.exec(text)
  if (fullMonth !== null) return monthWindow(fullMonth[0], Number(fullMonth[1]), Number(fullMonth[2]) - 1)
  const monthDay = /(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/u.exec(text)
  if (monthDay !== null) return singleDay(monthDay[0], year, Number(monthDay[1]) - 1, Number(monthDay[2]))
  const monthOnly = /(\d{1,2})\s*月/u.exec(text)
  if (monthOnly !== null) return monthWindow(monthOnly[0], year, Number(monthOnly[1]) - 1)
  return undefined
}

/** True when `isoTimestamp` falls inside `window`. */
export function inTimeWindow(window: TimeWindow, isoTimestamp: string | undefined): boolean {
  if (isoTimestamp === undefined || isoTimestamp === '') return false
  const parsed = Date.parse(isoTimestamp)
  if (!Number.isFinite(parsed)) return false
  return parsed >= window.startMs && parsed < window.endMs
}

export { DAY_MS }

const TIME_EXPRESSION_PATTERNS: readonly RegExp[] = [
  /(?:最近|近)\s*(?:\d+|[一二两三四五六七八九十]{1,2})\s*[天日]/gu,
  /(?:\d+|[一二两三四五六七八九十]{1,2})\s*天前/gu,
  /前天|昨天|昨日|今天|今日/gu,
  /上周|上个?星期|上星期|本周|这周|这星期|本星期/gu,
  /上个月|上月|这个月|本月/gu,
  /\d{4}\s*[-/年]\s*\d{1,2}\s*[-/月]\s*\d{1,2}\s*[日号]?/gu,
  /\d{4}\s*[-/年]\s*\d{1,2}\s*月?/gu,
  /\d{1,2}\s*月\s*\d{1,2}\s*[日号]?/gu,
  /\d{1,2}\s*月/gu,
]

/** Remove recognized time expressions so callers can tell pure-time queries from keyword queries. */
export function stripTimeExpressions(query: string): string {
  let text = query.normalize('NFKC')
  for (const pattern of TIME_EXPRESSION_PATTERNS) text = text.replace(pattern, ' ')
  return text.trim()
}
