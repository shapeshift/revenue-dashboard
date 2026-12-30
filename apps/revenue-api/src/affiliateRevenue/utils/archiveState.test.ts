import { afterEach, beforeEach, describe, expect, it } from 'bun:test'

import { MONAD_CHAIN_ID } from '../constants'

import { createEvmLogClient } from './evmLogClient'

const primary = 'https://primary.example'
const archive = 'https://archive.example'
const missing = 'Block requested not found. Request might be querying historical state that is not available.'
const originalFetch = globalThis.fetch
const originalArchive = process.env.MONAD_ARCHIVE_RPC_URL
const node = (chain = MONAD_CHAIN_ID) => createEvmLogClient(chain, primary, 'debridge')
const success = (result: unknown) => Response.json({ result })
const failure = (message = missing) => Response.json({ error: { message } })

type Request = { method: string; params: unknown[] }
const mockRpc = (respond: (url: string, request: Request) => Response) => {
  globalThis.fetch = ((url: string, init: RequestInit) => {
    const { method, params } = JSON.parse(init.body as string) as Request
    return Promise.resolve(respond(url, { method, params }))
  }) as unknown as typeof fetch
}

beforeEach(() => {
  delete process.env.MONAD_ARCHIVE_RPC_URL
})

afterEach(() => {
  globalThis.fetch = originalFetch
  if (originalArchive === undefined) delete process.env.MONAD_ARCHIVE_RPC_URL
  else process.env.MONAD_ARCHIVE_RPC_URL = originalArchive
})

describe('Monad state reads', () => {
  it('retries the missing block once, keeping the nonce and the exact height', async () => {
    const requests: Request[] = []
    mockRpc((_, request) => {
      requests.push(request)
      if (requests.length === 1) return failure()
      return success(request.method === 'eth_getBalance' ? '0x5' : '0x2')
    })

    expect(await node().getAccountState('0xa', 42)).toEqual({ balance: 5n, nonce: 2 })
    expect(requests).toEqual([
      { method: 'eth_getBalance', params: ['0xa', '0x2a'] },
      { method: 'eth_getTransactionCount', params: ['0xa', '0x2a'] },
      { method: 'eth_getBalance', params: ['0xa', '0x2a'] },
    ])
  })

  it('propagates a persistent miss rather than treating the block as empty', async () => {
    let calls = 0
    mockRpc(() => {
      calls++
      return failure()
    })
    expect(
      await node()
        .getCode('0xa', 42)
        .catch((error: Error) => error.message)
    ).toContain(missing)
    expect(calls).toBe(2)
  })

  it('uses the configured archive only for the missing reads and verifies the chain once', async () => {
    process.env.MONAD_ARCHIVE_RPC_URL = archive
    const requests: Request[] = []
    mockRpc((url, request) => {
      if (url === primary) return request.method === 'eth_getCode' ? success('0x') : failure()
      expect(url).toBe(archive)
      requests.push(request)
      if (request.method === 'eth_chainId') return success('0x8f')
      if (request.method === 'debug_traceBlockByNumber') return success([])
      return success('0x1')
    })
    const client = node()
    expect(await client.getCode('0xa', 42)).toBe('0x')
    expect(await client.getAccountState('0xa', 42)).toEqual({ balance: 1n, nonce: 1 })
    expect(await client.traceBlock(42)).toEqual([])
    expect(requests).toEqual([
      { method: 'eth_chainId', params: [] },
      { method: 'eth_getBalance', params: ['0xa', '0x2a'] },
      { method: 'eth_getTransactionCount', params: ['0xa', '0x2a'] },
      { method: 'debug_traceBlockByNumber', params: ['0x2a', { tracer: 'callTracer' }] },
    ])
  })

  it('rejects a different chain or missing archive state', async () => {
    process.env.MONAD_ARCHIVE_RPC_URL = archive
    mockRpc(url => (url === primary ? failure() : success('0x1')))
    expect(
      await node()
        .getCode('0xa', 42)
        .catch((error: Error) => error.message)
    ).toContain('not Monad mainnet')
    mockRpc((url, request) => (url === primary ? failure() : success(request.method === 'eth_chainId' ? '0x8f' : null)))
    expect(
      await node()
        .getCode('0xa', 42)
        .catch((error: Error) => error.message)
    ).toContain('returned null')
  })

  it('leaves other RPC errors and networks alone', async () => {
    process.env.MONAD_ARCHIVE_RPC_URL = archive
    const urls: string[] = []
    mockRpc(url => {
      urls.push(url)
      return failure(urls.length === 1 ? 'invalid params' : missing)
    })
    expect(
      await node()
        .getCode('0xa', 42)
        .catch((error: Error) => error.message)
    ).toContain('invalid params')
    expect(
      await node('eip155:1')
        .getCode('0xa', 42)
        .catch((error: Error) => error.message)
    ).toContain(missing)
    expect(urls).toEqual([primary, primary])
  })
})
