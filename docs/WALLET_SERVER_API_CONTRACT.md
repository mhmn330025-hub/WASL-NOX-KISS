# WASL NOX wallet server API contract (implementation gate)

Date: 2027-01-02
Branch: `cleanup-demo-content`
Status: contract and migration checklist only. No routes are implemented by this document.

## Security boundary

Every financial command must carry a Firebase ID token in `Authorization: Bearer <idToken>`. The server verifies the token cryptographically and derives the actor UID from the verified subject. Ignore actor UID, admin role, balance, amount, price, counterparty display name, and conversion values supplied by the client. Admin commands additionally load and verify the server-side admin authorization record.

All commands fail closed when trusted auth, durable Firestore transaction access, or the canonical wallet document is unavailable. No in-memory fallback is allowed for a financial operation.

## Proposed endpoints

| Method and path | Actor | Client input | Server-owned decisions |
|---|---|---|---|
| GET `/api/v1/wallet/me` | Signed-in user | None | UID, safe wallet projection, pagination cursor |
| GET `/api/v1/wallet/transactions` | Signed-in user | bounded page size and cursor | UID scope, query filters |
| POST `/api/v1/wallet/gifts` | Signed-in user | recipient UID, gift ID, request idempotency key, optional live session ID | gift price, recipient eligibility, ledger transfer, counters |
| POST `/api/v1/wallet/video-unlocks` | Signed-in user | video ID, request idempotency key | video author and current price, unlock entitlement, creator credit |
| POST `/api/v1/wallet/frames/purchase` | Signed-in user | frame ID, request idempotency key | frame price and ownership entitlement |
| POST `/api/v1/wallet/vip/upgrade` | Signed-in user | target tier, request idempotency key | allowed tier transition and price |
| POST `/api/v1/wallet/payout-requests` | Signed-in user | diamonds requested, payout method, destination, request idempotency key | conversion rates, minimum, available earnings, request lifecycle |
| POST `/api/v1/admin/wallet/recharges/:requestId/approve` | Authorized finance admin | request idempotency key, bounded review note | pending-state check, request amount, atomic credit, ledger and audit |
| POST `/api/v1/admin/wallet/payouts/:requestId/review` | Authorized finance admin | next state, request idempotency key, bounded review note | allowed transition, refund policy, atomic wallet/request/audit changes |

The endpoint names are proposed and must not be represented as available until implemented and tested.

## Idempotency contract

- Require a high-entropy client-generated key per user action (UUID recommended); never derive uniqueness from `Date.now()` alone.
- Scope the durable idempotency document by verified actor UID and operation. Store a hash of normalized request parameters.
- In one Firestore transaction, read the idempotency record, all relevant wallet/business documents, then write balance changes, immutable ledger entries, business state, and the completed idempotency response.
- A replay with identical normalized parameters returns the original result without a second write. Reuse with different parameters returns HTTP 409.
- Concurrent requests with the same key must serialize through the same transaction/document. Expiry/cleanup must never permit a key to be replayed while the underlying financial action can still be repeated.

## Atomic invariants

- NXC amounts are positive safe integers; no floating-point currency values.
- A debit cannot make balance negative. Missing or malformed wallet documents are errors, never implicit zero balances.
- Gift transfer: sender debit and recipient credit and both ledger entries commit together.
- Paid video unlock: buyer debit, creator credit (if applicable), unique unlock entitlement, video counter, and ledger entries commit together.
- Frame/VIP purchase: debit, entitlement/profile change, ledger entry, and idempotency result commit together.
- Recharge approval: only a pending request may be approved; request status, wallet credit, ledger, audit and idempotency result commit together.
- Payout submission: reserve/deduct diamonds and create the pending request and ledger/audit representation atomically. Define whether the NXC-equivalent field is informational or a liability; do not treat it as a wallet debit without a product/accounting decision.
- Payout rejection: only an eligible unpaid state may be rejected; return reserved diamonds exactly once in the same transaction as the state transition and audit. Paid requests cannot be refunded by the rejection path.

## Existing client migration map

| Existing function | Required replacement | Current hazard to remove |
|---|---|---|
| `sendGiftAtomic` | `POST /wallet/gifts` | Firebase client transaction and process-memory local API route; client-supplied gift price; timestamp-derived key |
| `unlockPaidVideoAtomic` | `POST /wallet/video-unlocks` | Client transaction; client fallback price; non-atomic in-memory preflight |
| `purchaseAvatarFrameAtomic` | `POST /wallet/frames/purchase` | Client transaction and local-memory route; timestamp-derived key |
| `upgradeVipTierAtomic` | `POST /wallet/vip/upgrade` | Client transaction and local-memory route |
| `submitCreatorPayoutRequest` | `POST /wallet/payout-requests` | Client reserves diamonds and creates payout/ledger docs; conversion computed client-side |
| `approveRechargeRequestAtomic` | Admin recharge approval endpoint | Client transaction credits wallet and updates request |
| `reviewPayoutRequestAtomic` | Admin payout review endpoint | Client transaction can refund reserved diamonds; transition must be enforced server-side |

## Release gates

1. Add a supported Firebase Admin SDK dependency and reproducible lockfile update, or another explicitly reviewed privileged Firestore adapter. Do not use Firebase Web SDK or public REST calls as an Admin substitute.
2. Configure runtime application-default credentials or secret-manager-backed credentials in the deployment environment. Never commit service-account JSON or private keys.
3. Implement the adapter and endpoints; test with Firestore Emulator and verified Firebase token fixtures.
4. Migrate all listed callsites and remove/disable corresponding client-side financial writes and local in-memory financial fallbacks.
5. Add concurrent debit, same-key replay, changed-parameter replay, admin authorization, unverified-email account, rollback, and reconciliation tests.
6. Only then propose Firestore rules changes and a separate deployment plan. No production changes are authorized by this document.

## Current implementation status

The repository currently has token-verification code and pure NXC arithmetic helpers, but no privileged Firestore Admin adapter. The endpoints above are not implemented. The Firebase client mutations and local in-memory financial routes remain migration work. No balances, live rules, or production services were changed.

## Existing PostgreSQL schema review (2027-01-02)

The checked-in `database/migrations/001_initial_schema.sql` is preparation-only and is not evidence of a deployed or connected database. Its wallet section has unresolved contract mismatches that must be addressed in a separately reviewed migration before it can back this API:

- `wallets.balance_nxc` and `total_earned_nxc` default to 100. Product requirement clarification: every newly registered account is intentionally granted a 100 NXC welcome gift by WASL NOX. Preserve this benefit. However, do not rely on an unledgered database default to issue it: create the wallet with a zero baseline (or an explicitly documented initial state), then issue the 100 NXC welcome grant exactly once through a server-authoritative, idempotent ledger-backed operation. The UI must show the actual balance after that grant; `—` remains appropriate only while the authoritative wallet state is unavailable.
- `wallet_transactions.type` currently permits only `welcome_bonus`, `recharge`, `gift_send`, `gift_receive`, `game_reward`, and `admin_adjust`. It does not cover the proposed paid-video, frame, VIP, payout reservation/refund, or other ledger event types.
- `idempotency_key` is globally unique, but the API contract scopes idempotency by verified UID and operation. The implementation must choose and document one canonical key format/index and store a normalized request hash plus replayable result; it must not assume the current column alone satisfies the contract.
- The schema has no complete wallet payout/diamond reservation model in this migration excerpt, and no implemented database driver or tested connection adapter is present in the server integration module.

These are findings only. This commit does not edit SQL migrations, connect a database, alter balances, deploy services, or change live Firestore rules. Do not use this preparatory schema as a wallet backend until a reviewed forward migration and concurrency-tested adapter exist.
