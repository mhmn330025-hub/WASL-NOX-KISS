# WASL NOX — authoritative service architecture

This document records the agreed target architecture. It supersedes earlier DBByte,
Firestore-wallet, and local in-memory persistence assumptions.

## Authoritative service responsibilities

| Service | Responsibility |
|---|---|
| Supabase PostgreSQL | Primary durable database: user-linked persistent application data, NXC wallet and immutable financial ledger |
| Firebase Authentication | Sign-in and identity for newly registered accounts |
| Firebase Firestore | Realtime data only where live document updates are useful; not the canonical NXC wallet |
| Firebase Cloud Messaging | Push notifications |
| Backblaze B2 | Image and video object storage |
| Upstash Redis | Temporary state, ephemeral coordination, and user presence |
| Node.js | Trusted application server, API endpoints, authorization, and background operations |

## Identity and wallet boundaries

- Firebase Authentication remains the user sign-in provider. Email/password registration does not require email verification; phone is optional; Google sign-in remains available.
- The backend must verify Firebase ID tokens cryptographically and derive the Firebase UID from the verified token. Never trust a client-supplied UID.
- Supabase is the durable source of truth for NXC balances and transactions. Firestore and process-memory Maps are not alternate wallet stores.
- A new account receives exactly 100 NXC through a server-authoritative, idempotent transaction with an immutable `welcome_bonus` ledger entry.
- Client applications never write wallet balances or financial ledger entries directly.
- Supabase service-role credentials, Backblaze keys, and Upstash tokens are server-only. Never use `VITE_*` prefixes for secrets.
- Existing Supabase Auth/profile and `nox_wallet` data are separate existing records. Do not import, match, reset, or mutate them as part of the new Firebase identity path without an explicit reviewed migration.

## Implementation status (2027-01-02)

### Repository work completed in this slice

- Added an isolated forward migration at `database/migrations/002_nox_core_supabase_wallet.sql`.
- The migration introduces a separate `nox_core` schema keyed by verified Firebase UID; it does not alter the existing `public.profiles`, `auth.users`, or `nox_wallet` schema.
- Added server-only Supabase RPC adapter for welcome-wallet creation and wallet reads.
- Added focused adapter tests and a rollout note.
- Updated `.env.example` to describe Backblaze B2, Upstash Redis, and Firebase Admin/FCM configuration without real credentials.

### Wallet cutover status (repository code only)

- The Firebase client now calls `/api/v1/nxc-wallet/*` for welcome-wallet bootstrap, wallet balance, and transaction history. The API derives identity from a verified Firebase ID token and uses the server-only Supabase adapter.
- Legacy `/api/v1/auth/*` process-memory account routes are blocked; Firebase Authentication is the only supported account identity path, preventing synthetic in-memory accounts and welcome balances.
- Legacy `/api/v1/wallet/*` process-memory endpoints are blocked at the Express layer to prevent route collisions and split-brain wallet reads/writes.
- The Firebase profile fallback endpoint no longer reads or returns the legacy Firestore `wallets` collection; wallet data is never sourced from Firestore or process memory.
- Firestore client rules deny reads and writes to the legacy `wallets` and `wallet_transactions` collections. The Supabase `nox_core` schema is the sole client-visible wallet source through authenticated Node.js APIs.
- Added the forward-only migration `003_nox_core_wallet_history.sql` for bounded ledger reads. It depends on migration 002.
- Legacy Firebase callable handlers that mutate NXC balances or wallet-related requests are now fail-closed. They must not be re-enabled until equivalent atomic Supabase operations and end-to-end tests exist.
- The legacy Firestore callable handlers for gifts, NXC purchases, recharge approval, payout reservation/review, paid video unlocks, and daily rewards are therefore unavailable for now. This is intentional protection against split-brain balances.
- Legacy in-memory reward claim/track APIs and marketplace NXC checkout are also blocked. Client-originated room/live gift events cannot increment gift totals or PK scores without a server-confirmed transaction; Firestore client rules deny direct writes to live gift totals and PK scores.
- The client still contains call sites for several legacy callable names; these now receive a controlled failed-precondition response. UI affordances should remain disabled or explain that the wallet operation is temporarily unavailable until the Supabase transaction endpoints are implemented.
- The Supabase migrations remain unapplied to production. The bootstrap endpoint will fail closed until migration 002 is safely applied and server-only Supabase environment variables are configured.

### Not yet connected or enabled

- The SQL migration has **not** been applied to the live Supabase project.
- The connected Supabase project contains existing profiles and wallet records in its separate NOX schema. The new NXC schema has not been created there.
- The adapter is a foundation; current client wallet call sites and Firebase callable financial operations still need to be migrated to this service before any financial operation can be enabled.
- Firebase Firestore remains in use for some existing realtime/product data, but it is not approved as the NXC wallet source.
- Backblaze B2, Upstash Redis, and FCM adapters still require implementation, server credentials, and integration tests. No provider secrets are committed.
- No production database migration, account creation, balance mutation, service deployment, or hosting change was performed in this slice.

## Rollout rules

1. Work on `cleanup-demo-content`; do not modify or merge `main`.
2. Review and test the forward SQL migration on an isolated Supabase development branch before applying it to the connected project. Do not create a paid branch or change billing without the required cost review.
3. Verify Firebase UID handling and new-account provisioning end to end before allowing NXC wallet creation.
4. Migrate every financial call site to server-owned Supabase transactions, then test replay, concurrency, insufficient funds, immutable ledger, and reconciliation.
5. Keep financial features fail-closed until all call sites and tests are migrated.
6. Configure Backblaze B2, Upstash Redis, and FCM using deployment secrets or workload identity; never commit credentials.
7. Do not deploy production services or alter existing records as part of repository-only work.
