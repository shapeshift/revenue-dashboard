import { describe, expect, test } from 'bun:test'

import { getDateEndTimestamp, getDateStartTimestamp, saveCachedFees } from '../cache'
import type { Fees } from '../types'

import { fetchUntil, getCachedFees } from './cachedFees'

const day = (date: string) => Math.floor(Date.parse(`${date}T12:00:00Z`) / 1000)
const fee = (date: string): Fees =>
  ({ amount: '1', assetId: 'a', chainId: 'test:gap', service: 'across', timestamp: day(date), txHash: date }) as Fees

describe('getCachedFees', () => {
  test('scans only contiguous gaps and reuses cached days, including empty ones', async () => {
    const [a, b, c, d, e, f] = ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05', '2026-01-06']
    saveCachedFees('across', 'test:gap', c, [fee(c)])
    saveCachedFees('across', 'test:gap', e, [])

    const calls: [number, number][] = []
    const fetchRange = (start: number, end: number) => {
      calls.push([start, end])
      return Promise.resolve([a, c, d, f].map(fee).filter(item => item.timestamp >= start && item.timestamp <= end))
    }
    const read = () => getCachedFees('across', 'test:gap', getDateStartTimestamp(a), getDateEndTimestamp(f), fetchRange)

    const fees = [a, c, d, f].map(fee)
    expect(await read()).toEqual({ fees, cacheHits: 2, cacheMisses: 4 })
    expect(await read()).toEqual({ fees, cacheHits: 6, cacheMisses: 0 })
    expect(calls).toEqual([
      [getDateStartTimestamp(a), getDateEndTimestamp(b)],
      [getDateStartTimestamp(d), getDateEndTimestamp(d)],
      [getDateStartTimestamp(f), getDateEndTimestamp(f)],
    ])
  })

  test('keeps completed gaps when a later gap fails', async () => {
    saveCachedFees('across', 'test:partial', '2026-01-02', [])
    const calls: number[] = []
    const start = getDateStartTimestamp('2026-01-01')
    const end = getDateEndTimestamp('2026-01-03')
    const read = () =>
      getCachedFees('across', 'test:partial', start, end, from => {
        calls.push(from)
        if (calls.length === 2) return Promise.reject(new Error('scan failed'))
        return Promise.resolve([])
      })

    expect(await read().catch((err: Error) => err.message)).toBe('scan failed')
    expect(await read()).toEqual({ fees: [], cacheHits: 2, cacheMisses: 1 })
    expect(calls).toEqual([start, getDateStartTimestamp('2026-01-03'), getDateStartTimestamp('2026-01-03')])
  })

  test('a second caller joins a scan already running for the same range', async () => {
    let calls = 0
    let finish: (fees: Fees[]) => void = () => {}
    const fetchRange = () => {
      calls++
      return new Promise<Fees[]>(resolve => (finish = resolve))
    }
    const [start, end] = [day('2026-02-01') - 43200, day('2026-02-01') + 43199]

    const first = getCachedFees('across', 'test:join', start, end, fetchRange)
    const second = getCachedFees('across', 'test:join', start, end, fetchRange)
    finish([])
    await Promise.all([first, second])

    expect(calls).toBe(1)
  })

  test('a failed scan is not remembered', async () => {
    let calls = 0
    const fetchRange = () => (++calls === 1 ? Promise.reject(new Error('no')) : Promise.resolve([]))
    const [start, end] = [day('2026-02-02') - 43200, day('2026-02-02') + 43199]

    await getCachedFees('across', 'test:retry', start, end, fetchRange).catch(() => {})
    await getCachedFees('across', 'test:retry', start, end, fetchRange)

    expect(calls).toBe(2)
  })
})

describe('fetchUntil', () => {
  const calls: [number, number][] = []
  const fetchRange = (start: number, end: number) => {
    calls.push([start, end])
    return Promise.resolve([])
  }

  test('clamps windows that cross the cutoff and skips windows after it', async () => {
    calls.length = 0
    const fetch = fetchUntil(100, fetchRange)

    await fetch(50, 150)
    await fetch(101, 200)

    expect(calls).toEqual([[50, 100]])
  })

  test('passes windows through when there is no cutoff', async () => {
    calls.length = 0
    await fetchUntil(undefined, fetchRange)(50, 150)

    expect(calls).toEqual([[50, 150]])
  })
})
