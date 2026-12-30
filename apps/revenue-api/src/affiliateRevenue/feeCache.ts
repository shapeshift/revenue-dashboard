import { Database } from 'bun:sqlite'
import { LRUCache } from 'lru-cache'

import { getDateEndTimestamp } from '../utils/date'

import type { Fees } from './types'

const DAY = 86_400_000
const onChain = new Set(['across', 'bobgateway', 'butterswap', 'cowswap', 'debridge', 'fynd', 'kyberswap', 'portals'])

// Bump when a change to fee extraction requires rebuilding history.
const VERSION = 1

type Entry = { fees: Fees[]; expires: number }

const openStore = (path: string) => {
  const db = new Database(path, { create: true })
  try {
    db.run('PRAGMA journal_mode=WAL')
    db.run('PRAGMA synchronous=NORMAL')
    db.run('PRAGMA max_page_count=131072') // 512 MiB at SQLite's default 4 KiB page size
    db.run('CREATE TABLE IF NOT EXISTS days (key TEXT PRIMARY KEY, fees TEXT NOT NULL, expires INTEGER NOT NULL)')
    db.run('CREATE INDEX IF NOT EXISTS expiry ON days(expires)')
    const prune = db.query('DELETE FROM days WHERE expires <= ?')
    const read = db.query<{ fees: string; expires: number }, [string, number]>(
      'SELECT fees, expires FROM days WHERE key = ? AND expires > ?'
    )
    const write = db.query('INSERT OR REPLACE INTO days (key, fees, expires) VALUES (?, ?, ?)')
    let pruneAt = 0
    return {
      get(key: string, now: number): Entry | undefined {
        const row = read.get(`${VERSION}:${key}`, now)
        if (!row) return
        const fees = JSON.parse(row.fees) as Fees[]
        if (!Array.isArray(fees)) return
        return { fees, expires: row.expires }
      },
      set(key: string, entry: Entry, now: number) {
        if (now >= pruneAt) {
          prune.run(now)
          pruneAt = now + DAY
        }
        write.run(`${VERSION}:${key}`, JSON.stringify(entry.fees), entry.expires)
      },
      close: () => db.close(),
    }
  } catch (error) {
    db.close()
    throw error
  }
}

export const createFeeCache = (path?: string) => {
  const memory = new LRUCache<string, Entry>({
    max: 50_000,
    maxSize: 500_000_000,
    sizeCalculation: entry => entry.fees.length * 200 + 100,
  })
  let store: ReturnType<typeof openStore> | undefined
  const disable = (error: unknown) => {
    console.warn('[FeeCache] Falling back to memory', error)
    store?.close()
    store = undefined
  }
  try {
    if (path) store = openStore(path)
  } catch (error) {
    disable(error)
  }

  return {
    get size() {
      return memory.size
    },
    get(key: string) {
      const now = Date.now()
      const hit = memory.get(key)
      if (hit && hit.expires > now) return hit.fees
      if (hit) memory.delete(key)
      try {
        const entry = store?.get(key, now)
        if (entry) memory.set(key, entry)
        return entry?.fees
      } catch (error) {
        disable(error)
        return undefined
      }
    },
    set(key: string, fees: Fees[], service: string, chainId: string, date: string) {
      const now = Date.now()
      // Give indexers two full days to catch up before retaining an EVM day for a month.
      const historical = now - getDateEndTimestamp(date) * 1000 >= 2 * DAY
      const longLived = historical && chainId.startsWith('eip155:') && onChain.has(service)
      const entry = { fees, expires: now + (longLived ? 30 : 1) * DAY }
      memory.set(key, entry)
      try {
        store?.set(key, entry, now)
      } catch (error) {
        disable(error)
      }
    },
    close: () => store?.close(),
  }
}
