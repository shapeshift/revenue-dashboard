import { isIP } from 'node:net'

import type { MiddlewareHandler } from 'hono'
import { getConnInfo } from 'hono/bun'

// The dashboard fetches affiliate and partner revenue together for each report.
const PER_CLIENT = 12
const PER_PROCESS = 60
const WINDOW_MS = 60_000

export const createRevenueLimiter = ({
  railway = Boolean(process.env.RAILWAY_SERVICE_ID),
  now = Date.now,
} = {}): MiddlewareHandler => {
  // Keep only admitted requests for one rolling minute, bounded even if every client is new.
  let recent: { ip: string; expires: number }[] = []

  return async (c, next) => {
    // Railway's public proxy sets X-Real-IP. Direct connections must use the socket address.
    const remote = railway ? c.req.header('X-Real-IP') : getConnInfo(c).remote.address
    const ip = remote && isIP(remote) ? remote : 'unknown'
    const time = now()
    recent = recent.filter(request => request.expires > time)
    const client = recent.filter(request => request.ip === ip)
    const blocked = client.length >= PER_CLIENT ? client : recent.length >= PER_PROCESS ? recent : null
    if (blocked) {
      c.header('Retry-After', String(Math.ceil((blocked[0].expires - time) / 1000)))
      return c.json({ error: 'Too many report requests. Try again shortly.' }, 429)
    }

    recent.push({ ip, expires: time + WINDOW_MS })
    await next()
  }
}
