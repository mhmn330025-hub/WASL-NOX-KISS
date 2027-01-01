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

## Approved direction for new accounts (2027-01-01)

The user approved Firebase Authentication as the unified authentication identity for **new accounts only**, with no email-verification requirement for signup. Existing accounts and existing sign-in behavior remain untouched; no legacy account inventory, matching, import, linking, or migration is authorized in this phase.

### Required implementation shape

- Firebase UID is the authentication subject for each newly provisioned account. Never trust a client-supplied UID; derive it from a verified Firebase ID token.
- Email/password signup may use Firebase Authentication without sending a verification email. Email remains unverified unless the user later verifies it.
- Phone-only signup without OTP cannot prove possession of the phone number. If retained, phone is an unverified contact/login alias only; never mark it verified, use it to auto-link an account, or treat it as proof of identity.
- A no-OTP phone signup requires a server-issued Firebase custom token, which in turn requires Firebase Admin credentials. Do not emulate a verified phone login or invent an email alias.
- Firebase Admin credentials must be added only through the confirmed deployment secret manager. The public Firebase web config is not an Admin credential.
- The canonical profile/data store and durable session strategy must be finalized before provisioning accounts. The current server Maps are process-local and are not production durable. Do not silently make Supabase and Firestore competing identity authorities.
- Existing Supabase wallet identities must not be assumed to match Firebase UIDs. No wallet or transaction writes/migrations are included in this phase.

### Firestore access boundary

- Current `firestore.rules` requires `email_verified == true` for most application collections through `isVerifiedUser()`. Therefore a new unverified Firebase account will authenticate successfully but will not automatically have the current client-side Firestore permissions.
- Do not change `isVerifiedUser()` globally and do not set a fabricated `email_verified` claim.
- Before changing rules, add Firebase Emulator configuration and automated rules tests. Then review every affected collection independently, especially users_private, conversations/messages, wallets, wallet_transactions, payment/recharge/payout requests, admin records, and media metadata.
- For collections where unverified users must have access, define narrowly scoped signed-in-user rules with ownership, field allowlists, membership checks, and server-only financial/admin operations. Sensitive data must remain protected.
- If the required rules cannot be proven safe in emulator tests, keep those operations behind server APIs instead of relaxing Firestore access.

### Rollout constraints

- Build and test new-account registration independently from existing login.
- Do not create or link accounts based on matching email/phone strings from old systems.
- Do not enumerate Firebase Auth users or legacy local accounts.
- Do not write wallet balances, NXC transactions, gifts, messages, or existing profiles during identity provisioning.
- Preserve API contracts until a replacement flow has passed tests.
- Do not deploy or alter production Firebase rules without a separate explicit approval after test results are reviewed.

## Next implementation unit

1. Add a reproducible Firebase Emulator test setup and baseline tests for the current rules. Do not edit production rules yet.
2. Confirm the deployment secret manager can securely hold Firebase Admin credentials. Do not request or accept service-account JSON in chat or commit it.
3. Add Firebase Admin SDK with a reproducible package-manager install and validated lockfile; do not hand-edit the lockfile.
4. Implement server-side ID-token verification and, separately, a custom-token path for phone-only accounts if the user retains that no-OTP signup option.
5. Decide and implement durable new-account profile provisioning with idempotency. Keep it separate from legacy account data and wallet state.
6. Design least-privilege Firestore rules for unverified new users collection by collection, then run emulator tests for allowed and denied access, including cross-user and cross-conversation attempts.
7. Only after test results are reviewed, ask for approval before changing deployed Firebase rules or production auth behavior.

No application code, dependencies, Firebase rules, accounts, sessions, Supabase data, B2 objects, or deployment settings were changed by this plan update.

## Backend runtime and deployment readiness review

Read-only repository review on 2027-01-01:

- `README.md` documents a combined Express + Vite server started by `npm start` (or `npm run dev`) and requires Node.js 22 or newer within major version 22.
- `package.json` declares `start: tsx server.ts`, `build: vite build`, `lint: tsc --noEmit`, and `test: tsx --test tests/*.test.ts`.
- `package-lock.json` is lockfileVersion 3 and its root dependency declarations match `package.json`. Firebase client SDK is present; `firebase-admin` is absent.
- `.env.example` documents a `PORT` variable. The current `server.ts` reads `process.env.PORT`, validates that it is an integer from 1 to 65535, and falls back to the documented local default only when the variable is unset. The HTTP server binds to `0.0.0.0`.
- `server.ts` starts the HTTP server on `0.0.0.0`; the app includes WebSocket handling in the same server process.
- No deployment provider, production service URL, or confirmed secret-injection mechanism is documented in the reviewed README/package files. A lookup of `.github/workflows` on this branch returned not found; no CI/deployment workflow was confirmed by this review.
- The repository exposes no confirmed safe route for adding Firebase Admin credentials. Do not add credentials to source control, and do not infer a host from development proxy settings.

### Readiness decision

Do not add Firebase Admin credentials or activate the verifier yet. First confirm the intended backend hosting/runtime target and its server-side secret mechanism. The runtime `PORT` handling is already implemented in `server.ts`; keep it covered by the build/typecheck/test workflow. Next, establish reproducible Firebase Emulator rules tests before any rules or Admin-auth changes. Only after that should the Admin SDK dependency be installed through npm with a regenerated lockfile and the credential supplied through the chosen host's secret store. No existing accounts should be enumerated, imported, matched, or linked in this phase.


## Confirmed registration input policy (2027-01-01)

- Email address and password are required for every new registration.
- Phone number is optional and may be left blank.
- No phone-only registration, SMS OTP, or paid SMS verification is part of the approved signup flow.
- Email verification is not required to complete signup. The account's email remains unverified unless the user independently verifies it later.
- The current branch now enforces the email-required/phone-optional input contract in both the registration form and the Express registration endpoint. This is only an input-validation change; it does **not** mean the Firebase Authentication identity bridge has been implemented. The existing local API registration/session model remains in place until the Firebase-backed new-account flow is implemented and tested separately.
- Existing login behavior, existing accounts, and phone-based login for existing accounts are not changed by this registration-only adjustment.
