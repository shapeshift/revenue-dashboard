import type { Service } from '../../types'
import { createInflight } from '../../utils/concurrency'
import {
  getCacheableThreshold,
  getDateEndTimestamp,
  getDateStartTimestamp,
  groupFeesByDate,
  recentFeeCache,
  saveCachedFees,
  splitDateRange,
  tryGetCachedFees,
} from '../cache'
import type { Fees } from '../types'

export type CachedFeesResult = {
  fees: Fees[]
  cacheHits: number
  cacheMisses: number
}

// A scan outlives its provider deadline so its result still lands, so a later sweep joins it instead of stacking another
const fetchSettledOnce = createInflight<Fees[][]>()
const fetchRecentOnce = createInflight<Fees[]>()

// Walk in UTC order so a cached day ends the preceding gap. Fetch gaps one at a time
// per chain, even if old and new cache entries alternate across a long report.
const fetchSettled = async (
  service: Service,
  chainId: string,
  dates: string[],
  fetchRange: (start: number, end: number) => Promise<Fees[]>
): Promise<CachedFeesResult> => {
  const days: Fees[][] = []
  const missing: string[] = []
  let cacheHits = 0

  const fetchGap = async () => {
    const start = getDateStartTimestamp(missing[0])
    const end = getDateEndTimestamp(missing[missing.length - 1])
    const gap = await fetchSettledOnce(`${service}:${chainId}:${start}:${end}`, async () => {
      const feesByDate = groupFeesByDate(await fetchRange(start, end))
      return missing.map(date => {
        // An empty day is a valid result too.
        const fees = feesByDate[date] ?? []
        saveCachedFees(service, chainId, date, fees)
        return fees
      })
    })
    for (const fees of gap) days.push(fees)
    missing.length = 0
  }

  for (const date of dates) {
    const cached = tryGetCachedFees(service, chainId, date)
    if (!cached) {
      missing.push(date)
      continue
    }
    if (missing.length) await fetchGap()
    days.push(cached)
    cacheHits++
  }
  if (missing.length) await fetchGap()

  return { fees: days.flat(), cacheHits, cacheMisses: dates.length - cacheHits }
}

const fetchRecent = async (
  service: Service,
  chainId: string,
  start: number,
  end: number,
  fetchRange: (start: number, end: number) => Promise<Fees[]>
): Promise<Fees[]> => {
  const key = `${service}:${chainId}:${start}:${end}`
  const cached = recentFeeCache.get(key)
  if (cached) return cached

  return fetchRecentOnce(key, async () => {
    const fees = await fetchRange(start, end)
    recentFeeCache.set(key, fees)
    return fees
  })
}

// For chains a swapper stopped routing: nothing past `until` is fetched, so the history before it stays
export const fetchUntil =
  (until: number | undefined, fetchRange: (start: number, end: number) => Promise<Fees[]>) =>
  (start: number, end: number): Promise<Fees[]> => {
    if (until === undefined) return fetchRange(start, end)
    if (start > until) return Promise.resolve([])
    return fetchRange(start, Math.min(end, until))
  }

export const getCachedFees = async (
  service: Service,
  chainId: string,
  startTimestamp: number,
  endTimestamp: number,
  fetchRange: (start: number, end: number) => Promise<Fees[]>,
  settleDelaySeconds?: number
): Promise<CachedFeesResult> => {
  const threshold = getCacheableThreshold(settleDelaySeconds)
  const { cacheableDates, recentStart } = splitDateRange(startTimestamp, endTimestamp, threshold)
  const [settled, recentFees] = await Promise.all([
    fetchSettled(service, chainId, cacheableDates, fetchRange),
    recentStart === null ? Promise.resolve([]) : fetchRecent(service, chainId, recentStart, endTimestamp, fetchRange),
  ])

  return { ...settled, fees: settled.fees.concat(recentFees) }
}
