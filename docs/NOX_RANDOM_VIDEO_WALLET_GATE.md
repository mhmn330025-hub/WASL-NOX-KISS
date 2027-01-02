# NOX Random Video — Wallet debit implementation gate

Status: implementation blocked safely; no production data or rules changed.

## Verified repository facts

- The active client wallet path is Firestore: `src/services/noxData.ts` reads `wallets/{uid}` and `wallet_transactions`.
- Firestore rules currently require `isVerifiedUser()` for wallet reads/updates and transaction creation. `isVerifiedUser()` requires `request.auth.token.email_verified == true`. This conflicts with the product decision that email verification is not required.
- Wallet creation is denied to clients (`allow create: if false`).
- The random-video endpoint currently returns HTTP 503 and explicitly does not debit NXC.
- The server verifies Firebase ID tokens through Identity Toolkit lookup, but it does not have an Admin SDK / privileged Firestore transaction client in its current imports.
- Supabase's `nox_wallet.transfer_coins` is a separate wallet system. It accepts Supabase profile UUIDs, not the Firebase UID returned by the current server auth path. Its existence does not establish a safe identity mapping or make it the current app wallet.

## Decision

Do not debit through Supabase and do not weaken Firestore rules globally. Do not use client-provided balances or client-side wallet writes for the random-video fee.

## Required safe implementation

1. Add a server-only Firebase Admin integration (or an equivalent trusted Firestore service) using a secret supplied through the hosting secret manager. Never commit service-account credentials.
2. Verify the Firebase ID token server-side and use only its verified UID.
3. In one Firestore transaction, read `wallets/{uid}`, check balance >= 50, and create a durable debit record keyed by `uid + requestId`. If the same key is retried, return the prior result without charging again. Reject reuse of a key with different request parameters.
4. Decrement `balanceNxc`, increment `totalSpentNxc`, and create `wallet_transactions` entry in the same transaction. Keep the operation server-only; do not relax global email-verification or ownership helpers.
5. Decide and implement the product refund policy for searches that fail to match. Until a durable refund transaction is implemented and tested, keep the charge-and-match endpoint disabled.
6. Add emulator tests for success, insufficient funds, duplicate retry, concurrent requests, and no debit on failed validation. Add a test proving unverified-email Firebase accounts can use only this narrowly scoped server operation, without broadening unrelated wallet permissions.
7. Only after wallet tests pass, implement queue/matching and RTC signalling. Keep production deployment and live rules changes separate and approval-gated.

## Current safety state

The endpoint remains fail-closed. No NXC has been charged by this feature. No live Firestore rules, wallet balances, Supabase schema, or production deployment were changed by this audit.
