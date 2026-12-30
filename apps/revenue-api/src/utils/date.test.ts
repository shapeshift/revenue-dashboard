import { describe, expect, test } from 'bun:test'

import { parseDateRange, timestampToDate } from './date'

describe('parseDateRange', () => {
  test('accepts a valid ordered range', () => {
    const result = parseDateRange('2024-01-01', '2024-12-31')
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.startTimestamp).toBeLessThan(result.endTimestamp)
    }
  })

  test('accepts a single-day range (start === end)', () => {
    const result = parseDateRange('2024-06-15', '2024-06-15')
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.startTimestamp).toBeLessThan(result.endTimestamp) // start 00:00:00Z, end 23:59:59Z
    }
  })

  test('rejects a reversed range', () => {
    const result = parseDateRange('2024-12-31', '2024-01-01')
    expect(result).toEqual({ ok: false, error: 'startDate must be on or before endDate' })
  })

  test('rejects a malformed date', () => {
    expect(parseDateRange('2024-1-1', '2024-01-01').ok).toBe(false)
    expect(parseDateRange('2024-01-01', undefined).ok).toBe(false)
  })

  test('rejects invalid calendar dates even when JavaScript normalises them', () => {
    expect(parseDateRange('2025-02-29', '2025-03-01').ok).toBe(false)
    expect(parseDateRange('2024-02-29', '2024-02-30').ok).toBe(false)
    expect(parseDateRange('2024-02-29', '2024-02-29').ok).toBe(true)
  })

  test('bounds both the report duration and the earliest date', () => {
    expect(parseDateRange('0000-01-01', '9999-12-31').ok).toBe(false)
    expect(parseDateRange('2013-12-31', '2014-01-01').ok).toBe(false)
    expect(parseDateRange('2014-01-01', '2016-12-31').ok).toBe(true)
    expect(parseDateRange('2014-01-01', '2017-01-01').ok).toBe(false)
  })

  test('clamps a future end to today UTC and rejects future-only windows', () => {
    const now = Date.now() / 1000
    const today = timestampToDate(now)
    const tomorrow = timestampToDate(now + 86_400)
    expect(parseDateRange(today, tomorrow)).toEqual(parseDateRange(today, today))
    expect(parseDateRange(tomorrow, tomorrow).ok).toBe(false)
  })
})
