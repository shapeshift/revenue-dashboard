export type AcrossTransfer = {
  orderId: string
  origin: {
    chain: { chainId: number }
    input: { token: { address: string }; amount?: string; amountUsd?: string }
  }
  submittedAt: string
  transactions: { type: string; transaction: { txnRef: string } }[]
  appFee?: { integratorEarningUsd?: string } | null
}

export type AcrossTransfersResponse = {
  transfers: AcrossTransfer[]
  pagination?: { nextCursor?: string | null }
}
