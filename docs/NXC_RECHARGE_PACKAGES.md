# WASL NOX — NXC recharge package specification

Status: catalogue specification committed; not a live recharge/crediting flow.

## Global unit

- 1 USD = 2,000 NXC.
- Package prices are defined in USD.
- Local display currency is derived from the user's IP country and a fresh USD exchange rate.
- Local currency is display/collection currency only; the canonical package price and NXC quantity remain USD/NXC values.
- A failed or uncertain country/rate lookup must fall back to USD, not guess.

## Packages

| Package | USD price | Base NXC | Package bonus | Total NXC |
|---|---:|---:|---:|---:|
| 1 | $1 | 2,000 | 0% | 2,000 |
| 2 | $5 | 10,000 | 0% | 10,000 |
| 3 | $10 | 20,000 | 0% | 20,000 |
| 4 | $15 | 30,000 | 10% (3,000) | 33,000 |
| 5 | $20 | 40,000 | 20% (8,000) | 48,000 |
| 6 | $50 | 100,000 | 100% (100,000) | 200,000 |

## First recharge promotion

The previously agreed first-recharge promotion is a separate one-time double-package bonus. Its stacking behavior with package-specific bonuses has not yet been specified. Do not calculate or grant this promotion until the rule is clarified and implemented as a server-side, idempotent ledger operation.

## Safety and rollout boundary

The package catalogue definition and arithmetic tests do not activate real payments or wallet credits. The existing Orange Cash callable path is disabled and the canonical Supabase wallet migrations have not been applied. Before live activation, implement and test a server-authoritative recharge request/review flow with immutable ledger entries, idempotency, verified admin approval, and secure country/FX resolution. Do not trust client-submitted NXC amounts, exchange rates, country codes, or bonus values. Do not credit a wallet based only on a submitted transfer reference.
