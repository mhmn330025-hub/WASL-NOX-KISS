# WASL NOX — Safe Launch Plan

**Working branch:** `cleanup-demo-content`  
**Scope:** canonical NXC wallet, authentication/authorization, gifts, notifications, media storage, live calls, full-app verification.  
**Policy:** finish and validate the application before selecting frontend hosting. No paid infrastructure, production schema changes, or real financial activation without a separate scoped approval.

## Current verified baseline

- Supabase is the intended canonical database for NXC balances and the immutable transaction ledger.
- Firebase Authentication remains the identity provider for new accounts. Email verification and OTP are intentionally not required; phone remains optional.
- The application uses Firebase UID as the wallet identity supplied only after server-side ID-token verification.
- Welcome grant is 100 NXC, idempotent and ledger-backed in the prepared SQL model.
- NXC conversion baseline is 2,000 NXC = 1 USD. Recharge packages and first-recharge bonus rules are defined in repository migrations.
- Manual Vodafone Cash requests are designed to require financial-admin review.
- Legacy in-memory and Firestore wallet mutations are fail-closed while their replacements are incomplete.
- Disposable PostgreSQL CI has applied migrations 002–007 and passed wallet, gift, recharge, idempotency, and concurrent first-recharge tests on prior validated commits. The latest security-test commit is undergoing its own full CI run.

## Workstream status

| Workstream | Current state | Release gate |
|---|---|---|
| 1. New security tests | Added regression coverage for Firebase identity binding, admin-only finance routes, service-role-only wallet RPCs, legacy mutation guards, gift activation, first-recharge locking, and client-side balance synthesis. | Latest CI must pass all tests, typecheck, and build. |
| 2. Unified wallet | Wallet read/history, welcome bootstrap, gift send, recharge requests, admin review, and payment settings have Supabase server adapters. VIP/frame/video/store/reward financial callables remain deliberately blocked until equivalent atomic ledger RPCs and tests exist. | Implement and test every enabled financial operation; keep all unfinished operations visibly disabled. |
| 3. Login and permissions | Firebase ID-token signature, audience, issuer, expiry, and time claims are checked. Financial admin routes require a verified bootstrap admin email, signed custom claims, or an active server-managed admin record. | Add live-account suspension/revocation handling and end-to-end authorization tests before production activation. |
| 4. Gift catalog and final prices | 50 gift records are present in migration 005, but all are inactive. The earlier sample prices are not final approvals. | Obtain and record the final price map; then enable only approved gifts and rerun concurrency/idempotency tests. |
| 5. Notifications, storage, live connection | FCM client/server delivery is not wired. Media upload currently writes to local disk; B2 is private and no durable per-media authorization/read model is implemented. Upstash Redis is not connected. Agora currently has no integrated RTC client SDK/token provider; token issuance now fails closed without a configured server signing key and is not advertised as RTC-ready. | Implement FCM, private B2 object signing plus metadata/ACL, Redis-backed shared rate limits/presence, and official Agora token generation + client join/leave flows. |
| 6. Full-app testing | Disposable PostgreSQL wallet integration and Firestore emulator suites exist. The latest commit's complete CI is still pending. | Pass CI, then run authenticated API and browser smoke tests for signup, wallet, gifts, admin review, media, notifications, and live sessions. |
| 7. Safe launch | No frontend host selected and no production NXC schema deployed. | Complete the staged rollout checklist below before choosing hosting and enabling money-related features. |

## Production database boundary

The connected Supabase production project currently contains the pre-existing `nox_wallet` schema and other application schemas. It has existing wallet-related tables and balance rows. The new `nox_core` wallet schema from repository migrations 002–007 is not recorded as applied in production.

**Do not alter, rename, delete, or migrate the existing `nox_wallet` schema. Do not apply migrations 002–007 to production as part of routine development.** Continue using disposable PostgreSQL CI for migration and transaction testing. A production cutover needs a reviewed backup/restore plan and a separate explicit approval.

## Staged launch checklist

### Stage A — code and test readiness
- [ ] Latest branch validation passes: typecheck, production build, full unit tests, and Firestore emulator tests.
- [ ] PostgreSQL migration suite passes from a clean disposable database, including concurrency tests.
- [ ] Add HTTP-level tests for Firebase-authenticated wallet routes and financial-admin denial cases.
- [ ] Verify no client or legacy route can mutate NXC, gift, recharge, payout, VIP, frame, video, reward, or store balances.
- [ ] Verify every unfinished paid feature is disabled in both UI and server.

### Stage B — service readiness
- [ ] Configure and verify Firebase Authentication and server-side identity checks.
- [ ] Prepare Supabase `nox_core` migrations and verify them on an isolated disposable database first.
- [ ] Configure server-only Supabase credentials; never expose service-role credentials to the browser.
- [ ] Configure Vodafone Cash destination from the admin panel only after admin authorization tests pass.
- [ ] Approve final gift prices and activate only those catalog rows.
- [ ] Configure a payout conversion rate only after the financial policy is approved.
- [ ] Complete FCM, private B2, Redis, and official Agora RTC integrations with separate failure and access-control tests.

### Stage C — controlled production cutover
- [ ] Take and verify a recoverable production backup.
- [ ] Review exact migration diff against the existing production schema; preserve all legacy schemas and records.
- [ ] Obtain explicit approval for the exact production migration and deployment window.
- [ ] Apply only the reviewed new schema; verify table grants, RLS, RPC grants, and migration history.
- [ ] Use designated test accounts and test-only balances to verify welcome grant, recharge request/review, gift transfer, and ledger history.
- [ ] Verify idempotent retries and concurrent admin approvals; reconcile balance totals against immutable ledger rows.
- [ ] Keep live recharge/paid operations disabled until a human verifies payment handling and admin audit logs.

### Stage D — launch and rollback
- [ ] Select frontend hosting only after the application is complete and the service gates above pass.
- [ ] Store all secrets in the selected host's server-side secret manager.
- [ ] Run signup/login, wallet, gift, admin, media, notification, and live-session smoke tests.
- [ ] Enable financial features gradually, one capability at a time, with monitoring and a tested kill switch.
- [ ] Roll back by disabling financial endpoints/features first; do not reverse or rewrite immutable ledger history. Restore database state only from the verified backup under an incident procedure.

## Explicit unresolved inputs

- Final NXC price for each of the 50 gifts.
- Payout conversion policy/rate and any minimum payout rules.
- Production service credentials and the final hosting choice.
- Approved production cutover window and explicit migration authorization.

Until those gates are complete, the application must not imply that real-money or paid actions are live, and must never simulate a successful wallet debit or credit in client state.
