# Local registration, Firebase identity, and persistence boundary

Branch: `cleanup-demo-content`

## Verified current behavior

- `POST /api/v1/auth/register` creates a random local UID, stores the account in `accountsByUid` and its indexes in process-memory Maps, then creates a random bearer token whose hash is stored in `sessionsByTokenHash`.
- `POST /api/v1/auth/login` looks up the account from those same process-memory Maps and creates another in-memory session.
- The local registration path does not create a Firebase Authentication user and does not issue a Firebase ID token.
- `src/components/AuthGate.tsx` passes the local API token to the app as `authMode: 'local_api'`.
- Firestore rules default-deny and most application data rules depend on `isVerifiedUser()`, which requires a Firebase-authenticated user with `email_verified == true`.
- The server's `verifyAnyUserRequest` can validate a local bearer token only by looking it up in its in-memory session Map. A token is not portable across independent server instances or restarts.
- The server also has a Firebase token lookup path using Identity Toolkit. It does not currently use Firebase Admin SDK.
- The repository does not contain a root `firebase.json` or a checked-in Firebase Emulator test setup at this branch.

## Why simply removing email verification is unsafe and insufficient

1. Local API accounts are not Firebase Authentication identities, so changing Firestore rules from verified-user to signed-in-user does not grant those local accounts Firestore access.
2. Broadly replacing `isVerifiedUser()` would grant new privileges to every signed-in Firebase user across collections that include private profile data, conversations, wallet and transaction records, and administrative records.
3. Local account/session Maps are process-local. A multi-instance deployment would produce inconsistent authentication and account visibility, and restarts would discard the in-memory records.
4. A private B2 object must not be authorized using a client-supplied UID or an ephemeral process-local session that cannot be consistently verified by every instance.

## Recommended architecture path (no production changes)

### Phase A — establish durable local identity first

- Choose the authoritative durable store for local accounts, NOX IDs, username/email/phone uniqueness, and sessions. Do not silently split identity between Firestore and Supabase.
- Implement a durable session store and token rotation/revocation; ensure all app instances can validate the same session.
- Preserve the existing login and registration API contracts while migrating new-account writes only. Do not import or merge legacy accounts.
- Add integration tests for duplicate registration races, login, banned accounts, restart persistence, multi-instance session validation, and session revocation.

### Phase B — define the Firestore boundary

Choose one explicit approach:
- **Server-mediated local accounts:** local accounts access Firestore-backed features only through authenticated server APIs. The server validates the durable local session and applies per-resource authorization. No broad Firestore rule relaxation is needed for local users.
- **Unified Firebase identity:** local registration also provisions a Firebase Auth identity without email verification, while server-side privileged actions verify Firebase ID tokens using Firebase Admin SDK. Firestore rules then grant only narrowly scoped access to unverified users, collection by collection. Sensitive collections remain protected by explicit verified/admin/ownership checks.

Do not mix the two approaches implicitly. A Firebase UID and a local NOX UID must have a documented, immutable mapping before any account data is written or migrated.

### Phase C — private media

- Derive owner UID only from a verified local session or Firebase ID token.
- Store object metadata and resource association durably.
- Authorize post/story/profile/chat reads against the authoritative resource and membership rules.
- Keep B2 private; do not expose permanent public URLs.
- Test cross-account and cross-conversation access denial before switching uploads from local disk.

## Approved direction (2027-01-01)

The user approved Firebase Authentication as the unified authentication identity for new accounts only, with no email-verification requirement for signup. Existing accounts and existing login behavior remain untouched; no legacy account inventory, matching, linking, import, or migration is authorized.

This decision selects Firebase as the authentication authority, but it does not by itself settle durable profile/wallet storage or grant unverified users access to Firestore. The existing rules still require verified email for most collections. Do not weaken the global helper. Use the staged implementation and emulator-test gates in `docs/architecture/identity-bridge-plan.md`.

Phone-only signup without OTP cannot prove possession of the number. Treat phone as an unverified contact/login alias only; do not auto-link accounts or mark the phone verified. A Firebase custom-token path requires server-side Firebase Admin credentials held in the deployment secret manager.


## Explicit non-changes

This document does not modify Firebase rules, Firebase Auth users, local account records, sessions, Supabase, B2, login/registration behavior, or production data.
