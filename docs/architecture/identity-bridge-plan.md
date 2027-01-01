# NOX Identity Bridge — Safe Implementation Plan

Status: new-user-only rollout approved; design only. No production database or authentication changes have been applied.

Scope decision: do not import, enumerate, match, or link existing Firebase, Supabase, or legacy local user accounts in this phase. Build a clean onboarding path for future registrations only. Existing sign-in behavior remains unchanged until the new path is implemented and tested.

Target branch: `cleanup-demo-content`

## Findings from the current application

- `src/lib/firebase.ts` initializes Firebase Auth and exports Google popup sign-in and sign-out.
- The configured Firebase project is `gen-lang-client-0922617641` (from `firebase-applet-config.json`). This is client configuration, not proof of Admin access or user inventory.
- `src/components/AuthGate.tsx` uses Firebase only for Google sign-in. Email/phone + password registration and login are sent to the Express API.
- `server.ts` stores local accounts, identifier indexes, and session records in process memory (`Map` instances). These are lost on restart and are not shared between multiple server instances.
- Local registration currently creates a random UUID and a password hash in the server process. Local login resolves email, phone, NOX ID, or username through in-memory indexes.
- The existing Supabase project already has `auth.users`, `public.profiles`, `public.nox_auth_aliases`, and private login lookup/rate-limit tables. Its wallet tables refer to Supabase auth identities. These are not yet proven to be the same identities used by the current Express local-auth flow.
- The current application must not assume that a Firebase UID, local NOX UUID, and Supabase `auth.users.id` are interchangeable.

## Required identity model

Use a server-verified external identity mapping. A Firebase UID is an external provider subject, not a NOX user ID.

Before implementation, settle and document the canonical NOX user ID and its relationship to the existing Supabase `auth.users.id`. The preferred target is one durable NOX identity backed by the existing Supabase auth/profile model, with a provider mapping that can associate a verified Firebase UID to that identity.

A proposed mapping table (not yet applied) would contain:
- `provider` (initially `firebase`);
- `provider_subject` (Firebase UID);
- `user_id` (canonical Supabase user UUID);
- `created_at` and `linked_at`;
- a unique constraint on `(provider, provider_subject)` and one-provider-subject-per-account protection as appropriate.

Do not create this table until the existing auth/profile triggers, foreign keys, account status rules, and wallet ownership semantics have been reviewed end-to-end.

## Authentication flow requirements

1. The client obtains a Firebase ID token after Google sign-in and sends it to the NOX backend over HTTPS.
2. The backend verifies the token using Firebase Admin SDK and the configured Firebase project. Never trust a client-supplied UID, email, or `emailVerified` flag.
3. The backend resolves the verified Firebase UID through the server-only identity mapping.
4. If no mapping exists, do not silently create a second account when a NOX account may already exist. Require an explicit, authenticated account-link flow.
5. Linking an existing account requires proof of control of that existing account (for example, an authenticated current NOX session or a successful password re-authentication). Matching email or phone text alone is not sufficient.
6. New-account provisioning must create the canonical auth/profile identity and mapping atomically or use a recoverable idempotent workflow. Do not create duplicate profiles on retries.
7. Existing local sessions must not be invalidated until durable session replacement and rollback behavior have been tested.

## Email and phone policy

- Preserve the requested no-OTP user experience where it can be done safely.
- Email/password can use Firebase email/password after a controlled migration, but existing passwords cannot be migrated by copying the current server's password hashes into Firebase. A password reset or a staged re-authentication/migration is required.
- Firebase Phone Authentication must not be used if SMS OTP is disallowed.
- A phone number without proof of possession is not a secure identity credential. It may be stored as an unverified login alias only if the product explicitly accepts the account-takeover risk; it must not be used to claim verified ownership or to auto-link accounts.
- Keep rate limits, password hashing, account suspension checks, and session revocation server-side.

## Data safety and rollout

- Do not copy or reset wallet balances, NXC transactions, gifts, or purchase records as part of identity rollout.
- Preserve all existing Firebase Firestore documents and rules until each collection has a reviewed migration and rollback plan.
- Keep the current local-auth endpoints available during a staged transition, but do not continue relying on in-memory Maps as the durable source of account identity.
- Add an audit trail for account linking/unlinking. Never allow a provider UID to be reassigned silently.
- Store Firebase Admin credentials and Supabase service-role credentials only in server-side deployment secrets. Never commit them or expose them to browser code.
- Add integration tests for duplicate signup, duplicate provider mapping, wrong Firebase project/audience, expired/revoked token, account-link proof, banned/suspended users, retry/idempotency, and rollback.
- Do not deploy schema changes or alter production RLS until a reviewed migration and explicit approval are available.

## Decisions for the new-user-only phase

- Existing account inventory and account matching are explicitly out of scope. Do not query or import existing Firebase Auth users, Supabase users, or legacy local accounts.
- Existing email/phone + password registration and login remain untouched during this phase.
- New Google registrations must be verified server-side using Firebase Admin SDK before any NOX identity is created.
- The Firebase Admin SDK is not currently declared in `package.json` or `package-lock.json`. Do not add an unpinned dependency or hand-edit a lockfile without a reproducible package-manager install and lockfile validation.
- No backend Firebase Admin credential or deployment-secret configuration has been confirmed. The public Firebase web config in `firebase-applet-config.json` is not an Admin credential and must never be used as one.
- The existing Express account/session store uses in-memory Maps and is not a durable identity store. Do not provision a permanent new user there as though it were production-ready or multi-instance safe.
- Before provisioning new accounts, choose and verify the durable canonical identity store and transaction/idempotency strategy. Existing Supabase tables and wallet ownership must be reviewed before any schema or auth writes.
- Do not change the client Google sign-in handler until the backend verifier, durable identity provisioning, and tests are ready.

## Next implementation unit

Prepare the server-side Firebase Admin integration only after the deployment environment can securely provide Admin credentials and the repository can update dependencies with a valid lockfile. Then implement a token-verification-only endpoint and tests that reject invalid, expired, revoked, and wrong-project tokens. It must not enumerate or import existing users. Follow with a separately reviewed, idempotent new-user provisioning step after the canonical identity store is confirmed. Do not migrate passwords, wallets, messages, or profile data in this phase.
