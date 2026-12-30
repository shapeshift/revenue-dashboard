import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test'

import { createFeeCache } from './feeCache'
import type { Fees } from './types'

const start = Date.parse('2026-12-15T12:00:00Z')
const day = 86_400_000
const fees: Fees[] = [
  {
    service: 'debridge',
    chainId: 'eip155:1',
    timestamp: start / 1000 - 10 * 86400,
    assetId: 'eth',
    amount: '90071992547409931234',
    txHash: '0xabc',
  },
]

describe('settled fee cache', () => {
  let dir: string
  let path: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fees-'))
    path = join(dir, 'fees.sqlite')
    setSystemTime(new Date(start))
  })
  afterEach(() => {
    setSystemTime()
    rmSync(dir, { recursive: true })
  })

  test('keeps historical EVM fees and empty days across restarts without extending their expiry', () => {
    const first = createFeeCache(path)
    first.set('fees', fees, 'debridge', 'eip155:1', '2026-12-05')
    first.set('empty', [], 'portals', 'eip155:10', '2026-12-06')
    first.close()

    setSystemTime(new Date(start + 29 * day))
    const second = createFeeCache(path)
    expect(second.get('fees')).toEqual(fees)
    expect(second.get('empty')).toEqual([])
    setSystemTime(new Date(start + 30 * day))
    expect(second.get('fees')).toBeUndefined()
    second.close()
    const third = createFeeCache(path)
    expect(third.get('empty')).toBeUndefined()
    third.close()
  })

  test('refreshes newly settled days and API data after one day', () => {
    const cache = createFeeCache()
    cache.set('new', [], 'debridge', 'eip155:1', '2026-12-14')
    cache.set('api', [], 'across', 'api', '2026-10-10')
    setSystemTime(new Date(start + day))
    expect(cache.get('new')).toBeUndefined()
    expect(cache.get('api')).toBeUndefined()
  })

  test('keeps serving from memory if the database cannot be opened', () => {
    writeFileSync(path, 'broken database')
    const cache = createFeeCache(path)
    expect(cache.get('fees')).toBeUndefined()
    cache.set('fees', fees, 'debridge', 'eip155:1', '2026-12-05')
    expect(cache.get('fees')).toEqual(fees)
  })
})
