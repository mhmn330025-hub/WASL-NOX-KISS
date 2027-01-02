# WASL NOX Wallet — cross-application remediation baseline

Date: 2027-01-02
Branch: `cleanup-demo-content`

## Immediate correction shipped

- Removed synthetic 100 NXC / 100 earned-NXC fallbacks from `src/App.tsx`.
- The app now keeps the wallet unavailable when the backend has not returned a real balance. A missing field is not converted into spendable-looking funds.
- `src/components/WalletAndProfileModules.tsx` displays an unavailable marker rather than inventing a 100 NXC balance.
- A real server-returned balance and explicitly supplied fallback wallet remain usable.

## Wallet-touching product surfaces found

| Surface | Current code path | Current risk / state |
|---|---|---|
| Wallet overview, transaction history | `fetchMyWallet`, `fetchMyTransactions` in `src/services/noxData.ts` | Firestore client reads; rules require verified email for wallet and ledger access. |
| Orange Cash recharge | `submitOrangeCashRechargeRequest`, `approveRechargeRequestAtomic` | Request is client-created; approval credits wallet in a client Firestore transaction. Admin/verification and idempotency need a server-owned transaction boundary. |
| Gifts / live gifts | `sendGiftAtomic` | Firebase path performs client Firestore debit and recipient credit. Local API path uses process-memory accounts/ledger. |
| Paid video unlock | `unlockPaidVideoAtomic` | Client Firestore transaction debits buyer and credits creator; separate local-memory route exists for local API sessions. |
| Avatar frames and VIP | `purchaseAvatarFrameAtomic`, `upgradeVipTierAtomic` | Firebase client transactions debit wallet; local API uses in-memory server account state. |
| Store checkout | `purchaseStoreProductAtomic` and `/api/v1/store/orders` | Local API path mutates in-memory accounts/ledger; Firestore path needs review as a trusted atomic purchase flow. |
| Creator payout | `submitCreatorPayoutRequest`, payout APIs | Payout request and diamond conversion/withdrawal need a single audited server-side lifecycle. |
| Arcade / daily rewards / paid spins | `/api/v1/rewards/*` | Current Express routes maintain reward state and some NXC balances in process memory; not durable across restarts or multiple instances. |
| Random video search | `/api/v1/random-video/search` | Deliberately fail-closed with HTTP 503; no NXC is charged. |

## Architecture blockers to resolve before enabling money movement

1. Firestore is the active Firebase client wallet source (`wallets/{uid}`, `wallet_transactions`), while the Express server has separate in-memory wallet/account state for local API sessions. These are not one ledger and must not be silently combined.
2. Firestore wallet reads, updates and ledger creation currently use `isVerifiedUser()`, which requires `email_verified == true`. That conflicts with the approved no-email-verification signup flow. Do not weaken the global rule helper; move money-changing operations behind a narrowly scoped trusted server boundary and define the exact read policy.
3. Firebase ID token lookup through Identity Toolkit currently returns a UID, but the Express server has no verified Firebase Admin SDK / privileged Firestore transaction adapter. A Firebase Web API key is not a server credential.
4. Some Firebase client transactions debit and credit balances directly. A preflight idempotency check does not make a later client transaction server-authoritative, and client-supplied catalog prices/recipient fields must not determine ledger amounts.
5. The Supabase wallet is a separate identity/data model using Supabase profile UUIDs. No verified mapping to Firebase UIDs has been established; do not route Firebase wallet activity to it.
6. Process-memory balances, transactions, rewards and idempotency sets are not durable or concurrency-safe across server instances.

## Required target design

- One canonical durable ledger and wallet store for the app. Until a reviewed migration is approved, retain Firestore as the current canonical wallet source; do not dual-write to Supabase.
- One server-only wallet service with narrow operations: read balance, debit, credit, transfer, reserve/refund, recharge approval, payout lifecycle, and append immutable ledger entries.
- Derive UID only from a cryptographically verified Firebase ID token. Never accept UID, balance, amount, merchant, or reward value as trusted client authority.
- Use Firestore transactions for balance + immutable ledger + business entitlement/order state in one atomic commit.
- Every operation has a stable idempotency key, validated parameters, and replay-safe response. Enforce non-negative balances and integer NXC amounts.
- Server-owned prices and eligibility for gifts, frames, VIP, video unlocks, store purchases, game stakes and rewards.
- Separate pending recharge/payout requests from actual ledger credits/debits. Manual recharge approval must be authorized, single-use, auditable and atomic.
- Add emulator tests for each operation: success, insufficient funds, replay, changed-parameter replay, concurrent requests, unauthorized UID, unverified email, missing wallet, and rollback when a related business write fails.
- Keep all production credentials, live Firestore rules, live balances and deployment settings untouched until explicitly approved.

## Work still not complete

This commit is a safety correction and an inventory, not a completed wallet migration. It does not enable random video, change Firestore rules, provision Firebase Admin credentials, migrate existing wallet records, or make the local API ledger durable. Paid features must remain disabled wherever their only debit path is an untrusted client transaction or process-memory state.


## Follow-up source audit (2027-01-02)

This audit was performed against branch `cleanup-demo-content`. It is a source-code review only; no live Firebase data, Firestore rules, production deployment, or user balances were changed.

### Confirmed findings

1. **Firebase client-side money movement remains present.** The following functions in `src/services/noxData.ts` use client Firestore transactions to mutate wallet balances and/or create financial records:
   - `purchaseAvatarFrameAtomic`: debits `wallets/{uid}`, updates profile progression, and creates a wallet transaction.
   - `upgradeVipTierAtomic`: debits the wallet, updates VIP/profile fields, and creates a wallet transaction.
   - `sendGiftAtomic`: debits sender and credits recipient in a client transaction. Its preceding `/wallet/idempotency-check` call is not a durable reservation or an atomic financial idempotency guarantee.
   - `unlockPaidVideoAtomic`: debits buyer and may credit creator in a client transaction. Its server idempotency preflight is likewise not an atomic ledger guarantee.
   - `submitCreatorPayoutRequest`: reduces earnings diamonds and creates payout/transaction records in a client transaction.
   - `approveRechargeRequestAtomic`: credits the wallet from a client transaction after checking a pending request.
   - `reviewPayoutRequestAtomic`: performs payout review/refund logic from a client transaction and requires a complete separate audit before replacement.

2. **Local API financial state is process memory.** `server.ts` stores accounts and idempotency keys in Maps/Sets. Wallet routes for video unlock, frame purchase, VIP, gifts, payouts, and related game/store flows mutate this process-local state. This is not durable across restarts and is not shared safely across multiple server instances.

3. **Idempotency check is not safe as a financial ledger primitive.** `/api/v1/wallet/idempotency-check` stores keys in an in-memory Set and clears the Set after a size threshold. It cannot guarantee durable exactly-once financial processing.

4. **Auth/rules mismatch remains.** Firestore rules use `isVerifiedUser()` for wallet and related collections. The current helper requires verified email, while the approved registration design does not require email verification. Do not weaken this helper globally; wallet/auth rules need a narrowly scoped, server-owned design.

5. **No verified Firebase Admin SDK dependency is declared in the inspected `package.json`.** Do not treat Firebase client SDK transactions or Identity Toolkit user lookup as privileged server-side authorization. A server wallet adapter must verify Firebase ID tokens with trusted Admin credentials and derive the UID from the verified token.

### Required target design before enabling money movement

- One server-owned wallet service and one durable backing store, with a proven Firebase UID identity boundary.
- Verified Firebase ID token on every financial command; ignore any client-supplied actor UID, role, balance, price, or recipient identity claims unless independently loaded and authorized server-side.
- Integer NXC amounts with strict positive/range validation; server-owned catalogue prices and payout conversion rules.
- Atomic transaction covering wallet balance changes, immutable ledger entries, business record state, and idempotency record.
- Durable unique idempotency key scoped to actor + operation; replay returns the original result and cannot double-charge or double-credit.
- No negative balances; reject missing/corrupt wallet documents rather than silently defaulting financial fields to zero.
- Explicit lifecycle/state transitions for recharge approval, payout review/rejection/refund, gifts, unlocks, store orders, VIP and frames.
- Audit metadata for administrative actions and reconciliation checks between wallet balances and ledger totals.
- Emulator/integration tests for concurrent spending, duplicate requests, retries, insufficient balance, missing wallets, unauthorized users, admin-only actions, and rollback behavior.

### Safety status

Until the above adapter and tests exist, do not claim the wallet is fully secured or unified. Do not deploy rule changes, write live balances, migrate Supabase wallet records, or enable any new financial path. Existing Firebase client-side transaction paths and local in-memory wallet paths are explicitly tracked as remediation work, not certified production-safe behavior.


### Additional Firestore-rules and test-coverage findings (2027-01-02)

6. **Wallet rules are not server-only for all mutations.** The `wallets/{userId}` rule correctly denies client creation and deletion, but still permits a verified owner to update selected fields for debits, reward credits, and diamond withdrawals, and permits a non-owner credit branch tied to a paired wallet decrease. The `wallet_transactions/{txId}` rule also explicitly permits client-authored records for `welcome_bonus` and `gift_send`, as well as several debit/reward/payout transaction types under balance-delta checks. These constraints are materially safer than unrestricted writes, but they do not meet the target of a single server-owned financial authority. Do not describe the current rules as fully server-only.

7. **Current automated tests do not prove financial correctness.** The inspected `tests/nox.test.ts` wallet coverage checks that an unauthenticated request to the idempotency-check endpoint receives HTTP 401. The inspected `tests/firestore-rules.test.ts` verifies unauthenticated access restrictions, unverified-user restrictions, and that clients cannot create wallet documents. It does not exercise authenticated concurrent debits, duplicate financial submissions, paired sender/recipient transfers, recharge approval replay, payout rejection/refund replay, ledger-to-balance reconciliation, or multi-instance persistence.

8. **Registration compatibility needs a deliberate wallet policy.** The current `isVerifiedUser()` requirement blocks unverified new users from wallet reads/writes and transaction access. This aligns with existing rules tests but conflicts with the product decision to allow new account registration without email verification. The fix must be scoped: allow authenticated users to read only their own safe wallet view where appropriate, while keeping all financial mutations behind verified server authorization and admin authorization. Do not relax unrelated social/content rules.

### Expanded implementation sequence

1. Freeze/disable client financial mutations behind feature gates without changing live rules until a reviewed migration is ready.
2. Add the trusted Firebase Admin token-verification and Firestore transaction adapter, including deployment-only credential configuration (never commit credentials).
3. Implement one operation at a time behind the central service: first read-only wallet view and ledger pagination, then purchase/debit operations, then transfers/creator credits, then recharge and payout admin workflows, then rewards/arcade/store.
4. Replace process-memory idempotency and account state; reject all writes if durable storage or trusted auth is unavailable.
5. Add emulator tests for authenticated-but-unverified new users, concurrent debits, duplicate keys, retries, replayed approvals, refund idempotency, cross-user transfers, and exact balance/ledger reconciliation.
6. Only after test evidence and explicit approval, prepare a narrow Firestore rules migration and a separate deployment plan. No live rollout is included in this branch work.


### Firebase server-token verification implementation (2027-01-02)

A first authentication-hardening slice has now been committed on `cleanup-demo-content`:

- Added `server/auth/firebaseIdToken.ts`, which validates Firebase ID-token structure, RS256 signature against Google's published Secure Token signing certificates, issuer, audience/project ID, subject, expiry, issued-at, and authentication-time claims. Signing certificates are cached according to their HTTP cache lifetime and refreshed once for an unknown key ID.
- Replaced the server's `accounts:lookup`-only identity checks in REST user auth, admin auth, and the profile fallback endpoint with cryptographic ID-token verification. This accepts legitimate newly registered accounts with `email_verified=false`; it does not weaken Firestore security rules or authorize financial writes.
- Removed the bootstrap administrator email from source code. Optional bootstrap identity is now supplied through `FIREBASE_ADMIN_BOOTSTRAP_EMAIL`; when unset, this bootstrap path is disabled and the existing active `admins/{uid}` document path remains.
- Added focused tests for valid unverified-email tokens, signature tampering, wrong audience/issuer, expiry, and unknown signing keys.

**Not yet complete:** no Firebase Admin SDK or trusted Firestore Admin transaction adapter has been added. No wallet mutation has been moved server-side, no client financial mutation has been enabled or newly authorized, no Firestore rules or balances were changed, and no production deployment was made. The in-memory session/idempotency and financial mutation risks remain open. The repository's `branch-checks.yml` runs typecheck, production build, and the test suite on branch pushes; wait for its run against the final commit before treating these changes as validated.

### Pure wallet arithmetic foundation (2027-01-02)

Added `server/wallet/walletMath.ts` with a side-effect-free NXC balance transition primitive. It accepts only non-negative safe-integer balances and positive safe-integer amounts, returns an explicit signed delta, rejects overdrafts, and rejects numeric overflow. Focused unit tests cover debit, credit, invalid amounts, invalid balances, and overflow.

This is a domain primitive only: it is not wired to routes or Firestore, does not authorize users, does not choose prices, does not write an immutable ledger, and does not provide durable idempotency or concurrency protection. No financial feature is enabled by this change.
