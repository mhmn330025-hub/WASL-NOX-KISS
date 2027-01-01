# Firebase + Firestore New-Account Authority Decision

Status: approved architecture direction; implementation remains gated on a confirmed server secret manager.

Date: 2027-01-01
Target branch: `cleanup-demo-content`

## Decision

For **new WASL NOX accounts only**:

- Firebase Authentication is the identity provider and the Firebase UID is the account document key.
- Cloud Firestore is the authoritative application profile store for newly created accounts, including `users_public/{uid}`, `users_private/{uid}`, and the unique NOX ID claim.
- Supabase is not used as a competing identity/profile authority in this phase. Do not change Supabase Auth, schemas, RLS, profiles, aliases, wallets, or transactions.
- Existing sign-in behavior and all existing account/data records remain outside this rollout. Do not enumerate, import, match, link, or migrate accounts.
- Email + password are required for signup. Do not send email verification or require `email_verified`. Phone is optional and is not an authentication factor or proof of ownership. No phone-only signup, SMS OTP, or paid SMS.
- Keep Google sign-in available; do not change its current flow as part of the email/password registration unit.
- Do not create wallets, issue welcome NXC, or write financial records during identity/profile provisioning.

## Required implementation boundary

1. The browser creates the Firebase email/password identity and obtains a Firebase ID token.
2. The browser sends the ID token plus the requested profile fields to the Express backend over HTTPS.
3. The backend verifies the token with Firebase Admin SDK for the configured Firebase project. Never trust a browser-supplied UID, email, or verification flag.
4. The backend derives UID/email from the verified token, validates all profile fields again, and creates the public profile, private settings, and NOX ID claim using an idempotent Firestore transaction or a recoverable server-side workflow.
5. Enforce uniqueness for NOX ID and username server-side. Do not let the browser choose or override the UID.
6. The backend must not create or modify wallet documents or ledger entries.
7. The client receives a server-confirmed profile/session result and proceeds only after provisioning succeeds. Handle partial failure/retry without creating duplicate claims or profiles.

## Security gates

- Firebase Admin credentials must be configured only in the confirmed backend host's secret manager or workload identity. Never commit credentials or paste them into chat.
- The backend hosting target and its secret-injection mechanism are not yet confirmed. Therefore Admin SDK installation/activation and server token verification remain blocked until that is established.
- Keep the global Firestore `isVerifiedUser()` helper unchanged. Do not weaken rules globally or fabricate email verification. Prefer Admin SDK server-side writes for bootstrap.
- Client access to unverified users' subsequent Firestore operations must be reviewed collection-by-collection and tested in the emulator before any rules change.
- Never deploy Firebase rules or change production Authentication settings without separate explicit approval.
- Keep wallet creation server-only and disabled until a separate audited, idempotent financial provisioning flow is approved.
- Do not treat Firebase UID as a Supabase `auth.users.id`; Supabase remains untouched.

## Current code gap

- `src/lib/firebase.ts` already exports email/password Firebase Auth functions.
- `src/components/AuthGate.tsx` still posts email/password registration and login to the legacy Express in-memory account endpoints; the Firebase email/password functions are not wired into that form.
- `server.ts` currently stores local accounts and sessions in process memory. This is not durable and must not become the new account authority.
- `firebase-admin` is not currently a project dependency, and no confirmed host secret manager is documented.
- `src/services/noxData.ts` currently attempts client-side Firestore profile bootstrap, which is incompatible with the current verified-user rule boundary for unverified email/password accounts. It must not be used as a workaround by relaxing the global rule.
- Client-side wallet creation and welcome-credit writes have been disabled; wallet creation remains denied by Firestore rules.

## Next safe implementation sequence

1. Confirm the backend host and secret manager; configure a server-only Firebase Admin credential without exposing it.
2. Add `firebase-admin` through npm and regenerate/validate `package-lock.json`.
3. Implement a server-only Firebase ID-token verifier and an idempotent Firestore profile/NOX ID provisioning endpoint.
4. Add emulator-backed tests for token rejection, ownership, duplicate NOX IDs/usernames, retries, and cross-user access.
5. Wire only **new email/password registration** to Firebase Auth + the server provisioning endpoint. Preserve the existing login flow until a separately tested replacement is approved.
6. Review unverified-user client permissions collection by collection. Do not deploy rules without separate approval.

No production Firebase settings/rules, Supabase records, wallet balances, accounts, or deployments are changed by this decision record.
