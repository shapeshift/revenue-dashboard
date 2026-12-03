import axios from 'axios'

import { bn, bnOrZero } from '../../lib/bignumber'
import { withRetry } from '../../utils/retry'
import { SOLANA_CHAIN_ID } from '../constants'
import type { Fees } from '../types'
import { buildAssetId } from '../utils'

import { ACROSS_API_URL } from './constants'
import type { AcrossTransfer, AcrossTransfersResponse } from './types'

const ACROSS_SOLANA_CHAIN_ID = 34268394551451

const toChainId = (acrossChainId: number): string =>
  acrossChainId === ACROSS_SOLANA_CHAIN_ID ? SOLANA_CHAIN_ID : `eip155:${acrossChainId}`

const toFee = (transfer: AcrossTransfer): Fees | undefined => {
  const earningUsd = bnOrZero(transfer.appFee?.integratorEarningUsd)
  if (earningUsd.lte(0)) return

  const { chain, input } = transfer.origin
  const chainId = toChainId(chain.chainId)
  const inputUsd = bnOrZero(input.amountUsd)
  const amount = inputUsd.gt(0)
    ? bn(input.amount ?? 0)
        .times(earningUsd)
        .div(inputUsd)
        .toFixed(0)
    : '0'
  const deposit = transfer.transactions.find(({ type }) => type === 'deposit')

  return {
    service: 'across',
    chainId,
    assetId: buildAssetId(chainId, input.token.address),
    amount,
    amountUsd: earningUsd.toString(),
    timestamp: Math.floor(new Date(transfer.submittedAt).getTime() / 1000),
    txHash: deposit?.transaction.txnRef ?? transfer.orderId,
  }
}

export const getApiFees = async (startTimestamp: number, endTimestamp: number): Promise<Fees[]> => {
  const apiKey = process.env.ACROSS_API_KEY
  if (!apiKey) throw new Error('ACROSS_API_KEY env var not set')

  const fees: Fees[] = []
  let cursor: string | undefined

  do {
    const { data } = await withRetry('across', () =>
      axios.get<AcrossTransfersResponse>(`${ACROSS_API_URL}/v1/transfers`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        params: {
          limit: 100,
          statusState: 'completed',
          fromSubmittedAt: new Date(startTimestamp * 1000).toISOString(),
          toSubmittedAt: new Date(endTimestamp * 1000 + 999).toISOString(),
          cursor,
        },
      })
    )

    if (!Array.isArray(data?.transfers)) throw new Error('[across] Invalid /v1/transfers response')

    for (const transfer of data.transfers) {
      const fee = toFee(transfer)
      if (fee) fees.push(fee)
    }

    cursor = data.pagination?.nextCursor ?? undefined
  } while (cursor)

  return fees
}
