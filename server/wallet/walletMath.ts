export type NxcBalanceDirection = 'debit' | 'credit';

export interface NxcBalanceTransition {
  balanceBeforeNxc: number;
  balanceAfterNxc: number;
  deltaNxc: number;
}

/**
 * Pure wallet-domain arithmetic.
 *
 * This function deliberately performs no persistence, authorization, pricing,
 * ledger writes, or idempotency checks. Callers must supply a server-derived
 * amount and execute the returned transition inside a durable transaction.
 */
export function calculateNxcBalanceTransition(
  balanceBeforeNxc: number,
  direction: NxcBalanceDirection,
  amountNxc: number,
): NxcBalanceTransition {
  if (!Number.isSafeInteger(balanceBeforeNxc) || balanceBeforeNxc < 0) {
    throw new Error('Wallet balance must be a non-negative safe integer');
  }
  if (!Number.isSafeInteger(amountNxc) || amountNxc <= 0) {
    throw new Error('NXC amount must be a positive safe integer');
  }
  if (direction !== 'debit' && direction !== 'credit') {
    throw new Error('Unsupported wallet balance direction');
  }

  const deltaNxc = direction === 'debit' ? -amountNxc : amountNxc;
  const balanceAfterNxc = balanceBeforeNxc + deltaNxc;
  if (!Number.isSafeInteger(balanceAfterNxc)) {
    throw new Error('Wallet balance transition exceeds the safe integer range');
  }
  if (balanceAfterNxc < 0) {
    throw new Error('Insufficient NXC balance');
  }

  return { balanceBeforeNxc, balanceAfterNxc, deltaNxc };
}
