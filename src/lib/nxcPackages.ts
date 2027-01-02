/**
 * Canonical WASL NOX NXC recharge package definitions.
 *
 * Prices are USD-denominated. 2,000 NXC = USD 1.
 * Currency display is a presentation concern and must use a trusted server-side
 * country/rate result; never accept client-calculated NXC or bonus amounts.
 *
 * Recharge crediting remains disabled until the Supabase-backed manual review
 * workflow is deployed. This file is a catalogue definition, not a payment rail.
 */
export const NXC_USD_RATE = 2_000 as const;

export interface NxcRechargePackage {
  id: string;
  title: string;
  priceUsd: number;
  baseNxc: number;
  bonusPercent: number;
  bonusNxc: number;
  totalNxc: number;
}

const packageRows = [
  ['pkg_usd_1', 'باقة البداية', 1, 0],
  ['pkg_usd_5', 'باقة المبدعين', 5, 0],
  ['pkg_usd_10', 'باقة النشاط', 10, 0],
  ['pkg_usd_15', 'باقة التميز', 15, 10],
  ['pkg_usd_20', 'باقة الاحتراف', 20, 20],
  ['pkg_usd_50', 'باقة الأسطورة', 50, 100],
] as const;

export const NXC_RECHARGE_PACKAGES: readonly NxcRechargePackage[] = Object.freeze(
  packageRows.map(([id, title, priceUsd, bonusPercent]) => {
    const baseNxc = priceUsd * NXC_USD_RATE;
    const bonusNxc = (baseNxc * bonusPercent) / 100;
    return Object.freeze({
      id,
      title,
      priceUsd,
      baseNxc,
      bonusPercent,
      bonusNxc,
      totalNxc: baseNxc + bonusNxc,
    });
  }),
);

export function convertUsdToLocalCurrency(
  priceUsd: number,
  usdToLocalRate: number,
): number {
  if (!Number.isFinite(priceUsd) || priceUsd <= 0 ||
      !Number.isFinite(usdToLocalRate) || usdToLocalRate <= 0) {
    throw new Error('Invalid currency conversion input');
  }
  return Math.round((priceUsd * usdToLocalRate + Number.EPSILON) * 100) / 100;
}
