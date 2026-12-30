import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { createRevenueLimiter } from './revenueLimiter'

function setup(railway = true) {
  let time = 0
  const app = new Hono()
  app.get('/api/v1/:type/revenue', createRevenueLimiter({ railway, now: () => time }))
  app.get('/api/v1/:type/revenue', c => c.text('admitted'))
  const request = (ip: string, route = 'affiliate') =>
    app.request(
      `/api/v1/${route}/revenue`,
      { headers: { 'X-Real-IP': ip, 'X-Forwarded-For': ip } },
      { requestIP: () => ({ address: '127.0.0.1' }) }
    )

  return {
    request,
    advance: (ms: number) => {
      time += ms
    },
  }
}

describe('revenue rate limits', () => {
  test('shares the client limit across both routes and releases each slot after a minute', async () => {
    const { request, advance } = setup()
    const ip = '192.0.2.1'
    expect((await request(ip)).status).toBe(200)
    advance(1500)
    for (let i = 0; i < 11; i++) expect((await request(ip)).status).toBe(200)
    const denied = await request(ip, 'partner')
    expect(denied.status).toBe(429)
    expect(denied.headers.get('Retry-After')).toBe('59')
    expect((await request('192.0.2.2')).status).toBe(200)

    advance(58_500)
    expect((await request(ip, 'partner')).status).toBe(200)
    expect((await request(ip)).status).toBe(429)
  })

  test('ignores forwarded addresses on direct connections', async () => {
    const { request } = setup(false)
    for (let i = 0; i < 12; i++) expect((await request(`192.0.2.${i}`)).status).toBe(200)
    expect((await request('192.0.2.13')).status).toBe(429)
  })

  test('caps total requests even if every IP is different', async () => {
    const { request, advance } = setup()
    for (let i = 0; i < 60; i++) expect((await request(`192.0.2.${i}`)).status).toBe(200)
    expect((await request('192.0.2.61')).status).toBe(429)
    advance(60_000)
    expect((await request('192.0.2.61')).status).toBe(200)
  })
})
