import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NXC_RECHARGE_PACKAGES, NXC_USD_RATE, convertUsdToLocalCurrency } from '../src/lib/nxcPackages';

describe('WASL NOX NXC recharge package catalogue', () => {
  it('uses the agreed global USD conversion rate', () => {
    assert.equal(NXC_USD_RATE, 2_000);
  });

  it('defines exactly six packages with the agreed prices and bonuses', () => {
    assert.deepEqual(
      NXC_RECHARGE_PACKAGES.map((p) => [p.priceUsd, p.baseNxc, p.bonusPercent, p.bonusNxc, p.totalNxc]),
      [
        [1, 2_000, 0, 0, 2_000],
        [5, 10_000, 0, 0, 10_000],
        [10, 20_000, 0, 0, 20_000],
        [15, 30_000, 10, 3_000, 33_000],
        [20, 40_000, 20, 8_000, 48_000],
        [50, 100_000, 100, 100_000, 200_000],
      ],
    );
  });

  it('converts USD prices using a supplied positive exchange rate', () => {
    assert.equal(convertUsdToLocalCurrency(5, 50), 250);
  });

  it('rejects invalid exchange rates and prices', () => {
    assert.throws(() => convertUsdToLocalCurrency(5, 0));
    assert.throws(() => convertUsdToLocalCurrency(-1, 50));
    assert.throws(() => convertUsdToLocalCurrency(Number.NaN, 50));
  });
});
