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

## Hosting/runtime boundary confirmed on 2027-01-02

- The repository's current backend entry point is an Express server started with `tsx server.ts` (see `package.json` scripts). The checked-in server is not an AppDeploy SDK router/handler.
- AppDeploy's documented secret API is available to AppDeploy SDK backend code through `secrets.readSecret()`; the SDK documentation does not establish that these secrets are exposed as environment variables to this separate Express process.
- The existing AppDeploy app `wasl-nox-realtime-proof-lab-hf3hm8` is a separate Realtime Proof Lab deployment, not evidence that the GitHub Express server is deployed there. Its currently listed production secret names include `FIREBASE_WEB_API_KEY` only; no Firebase Admin credential is configured there.
- Therefore, do not create or bind a Firebase service-account secret to the Proof Lab and assume it will enable the GitHub endpoint. First identify and verify the actual hosting target for the Express server, then use that host's supported secret manager and deployment workflow. If the intended target is AppDeploy, implement and test a deliberate AppDeploy backend adapter rather than assuming the Express server runs unchanged.
- No Firebase Admin dependency, service-account secret, Firestore rule, wallet mutation, or deployment was added as part of this hosting-boundary review.

## Product delivery decision — build before choosing hosting

- The product is being built as an application first. Frontend hosting will be selected after the application is complete; AppDeploy Proof Lab is not the assumed hosting target.
- Keep the backend and wallet integration host-neutral during development: isolate Firebase Admin initialization behind a server-only module that reads credentials from environment/secret injection, and fail closed when credentials are absent.
- Develop and verify wallet logic against the Firebase Emulator and CI without requiring a production hosting provider or production service-account secret.
- Defer production secret provisioning, host-specific adapters, deployment configuration, and production rollout until the hosting decision is made. This does not block implementing and testing the core wallet transaction locally/in CI.
- Keep the existing Express server as the current development backend unless the architecture is deliberately changed; do not couple the product to the Proof Lab.
