import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateNxcBalanceTransition } from '../server/wallet/walletMath';

describe('NXC wallet balance arithmetic', () => {
  it('calculates a debit without allowing a negative balance', () => {
    assert.deepEqual(calculateNxcBalanceTransition(100, 'debit', 35), {
      balanceBeforeNxc: 100,
      balanceAfterNxc: 65,
      deltaNxc: -35,
    });
  });

  it('calculates a credit using integer NXC', () => {
    assert.deepEqual(calculateNxcBalanceTransition(100, 'credit', 35), {
      balanceBeforeNxc: 100,
      balanceAfterNxc: 135,
      deltaNxc: 35,
    });
  });

  it('rejects an overdraft', () => {
    assert.throws(() => calculateNxcBalanceTransition(10, 'debit', 11), /Insufficient NXC balance/);
  });

  it('rejects zero, negative, fractional, and unsafe amounts', () => {
    for (const amount of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      assert.throws(() => calculateNxcBalanceTransition(10, 'credit', amount));
    }
  });

  it('rejects invalid or unsafe stored balances and overflow', () => {
    for (const balance of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN]) {
      assert.throws(() => calculateNxcBalanceTransition(balance, 'debit', 1));
    }
    assert.throws(() => calculateNxcBalanceTransition(Number.MAX_SAFE_INTEGER, 'credit', 1));
  });
});
