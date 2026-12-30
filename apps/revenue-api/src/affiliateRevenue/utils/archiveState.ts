import { createSemaphore } from '../../utils/concurrency'
import { withRetry } from '../../utils/retry'
import { MONAD_CHAIN_ID } from '../constants'

import { createRpcCaller, RpcError } from './rpcCall'

type StateReader = <T>(method: string, params: unknown[]) => Promise<T>

const limitArchive = createSemaphore(5)
const missingBlock = (error: unknown) =>
  error instanceof RpcError && /^Block requested not found\b/i.test(error.rpcMessage ?? '')

// Monad returns the same error for a node missing the tip and one missing historical state.
// Always keep the original height: a different block could hide a treasury balance change.
export const createMonadStateReader = (primary: StateReader): StateReader => {
  const url = process.env.MONAD_ARCHIVE_RPC_URL
  const archive = url ? createRpcCaller(url) : undefined
  let chain: Promise<string> | undefined

  return async <T>(method: string, params: unknown[]): Promise<T> => {
    const block = method === 'debug_traceBlockByNumber' ? params[0] : params[1]
    if (!archive) {
      return withRetry(`monad/${method}/${block}`, () => primary<T>(method, params), {
        maxRetries: 1,
        shouldRetry: missingBlock,
      })
    }

    try {
      return await primary<T>(method, params)
    } catch (error) {
      if (!missingBlock(error)) throw error
      return limitArchive(async () => {
        chain ??= archive<string>('eth_chainId', [])
        if (`eip155:${Number(await chain)}` !== MONAD_CHAIN_ID) throw new Error('Archive RPC is not Monad mainnet')

        const result = await archive<T | null>(method, params)
        if (result === null) throw new Error(`Monad archive returned null for ${method}`)
        return result
      })
    }
  }
}
