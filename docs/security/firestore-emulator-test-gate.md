# Firestore Emulator Test Gate

This repository now declares a local Firestore Emulator configuration in `firebase.json`.
It binds only to loopback (`127.0.0.1:8080`) and loads the checked-in `firestore.rules`.
It does not connect to or modify the production Firestore database.

## Required test dependencies

Before running rules tests, add and lock compatible versions of:
- `firebase-tools` (emulator runner)
- `@firebase/rules-unit-testing` (authenticated and unauthenticated rules contexts)

Do not hand-edit `package-lock.json`. Install dependencies with the repository's supported Node 22 toolchain and commit the generated lockfile.

## Required test matrix

Use a dedicated non-production project ID (for example `demo-wasl-nox-rules`) and initialize the test environment with the exact checked-in rules.

1. Unauthenticated clients cannot read or write user, wallet, NOX ID, or private data.
2. A signed-in but unverified new user is denied access to existing protected collections.
3. A verified user retains the currently intended access to their own public/private profile and existing permitted features.
4. A user cannot read or write another user's private profile or wallet.
5. A user cannot create, update, or delete wallet balances, wallet transactions, reward claims, recharge or payout records by direct client writes.
6. NOX ID claims are unique, self-owned, format-validated, and cannot be reassigned or enumerated.
7. Profile bootstrap is idempotent: retries cannot overwrite an existing profile or reset an existing wallet.
8. Admin documents, audit logs, system settings, and administrative operations remain inaccessible to ordinary users.
9. Any proposed unverified-user onboarding exception is restricted to minimal self-owned onboarding data; it must not grant access to social, messaging, media, wallet, reward, or administrative collections.
10. Verify both positive and negative cases for every changed match block.

## Security decision still required

Do not weaken `isVerifiedUser()` or `isOwner()` globally. The current profile bootstrap writes `users_public`, `users_private`, and a wallet (including a 100 NXC welcome balance) from the browser. The wallet and reward path must be moved behind a trusted, idempotent server-side authority before any client rule grants are considered.

No production rules deployment is authorized by this configuration or test plan.
