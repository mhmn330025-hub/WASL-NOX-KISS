# Firestore rules and upload-auth audit

Branch: `cleanup-demo-content`

## Files inspected

- `firestore.rules`
- `src/lib/firebase.ts`
- `server.ts` (`verifyAnyUserRequest` and media upload route)
- `src/services/noxData.ts`

## Findings

### 1. Firestore currently requires verified email for nearly all application data

The global Firestore rule denies all access by default. The shared `isVerifiedUser()` helper requires both a signed-in Firebase user and `request.auth.token.email_verified == true`. Most user, post, story, conversation, message, wallet, and other application rules depend on this helper.

This conflicts with the product decision to allow registration without email verification. A user can potentially obtain a Firebase ID token and pass the server upload token lookup while still being denied direct Firestore access by the current rules.

Do not solve this by weakening the global rules or replacing `isVerifiedUser()` globally. That would affect many sensitive collections, including wallet and private user data.

### 2. Upload route accepts two identity mechanisms

`verifyAnyUserRequest` currently:
- accepts an in-memory local session token if it maps to a non-banned local account;
- otherwise validates a Firebase ID token through the Firebase Identity Toolkit `accounts:lookup` endpoint and obtains the UID from the returned account record.

The upload route correctly uses the UID returned by this verifier rather than the client-supplied `ownerUid` for its response and local file operation. The request's `ownerUid` field is not used to determine the authenticated owner.

However, local sessions are stored in process memory and are not a durable multi-instance authentication mechanism. Firebase ID token verification is currently performed through Identity Toolkit rather than Firebase Admin SDK.

### 3. Firestore media references are URL strings

Posts and stories accept a `mediaUrl` string. Conversation message rules use a separate message validation helper. The repository has no `storage.rules` or `firebase.json` at the inspected branch path, so there is no checked-in Firebase Storage policy to audit here.

### 4. Current static upload path is not private

The server mounts `/uploads` with `express.static`. Anyone who knows a generated URL can fetch that file without an application-level owner, post visibility, or conversation-membership check. A private B2 bucket will require replacing this behavior with a protected read endpoint or authorization-checked short-lived signed URLs.

## Required safe decisions before code changes

1. Decide how non-email-verified users should access Firestore without broadening access to sensitive collections. This requires an explicit security policy decision; do not infer that every signed-in account should gain access to wallet, private profile, or admin data.
2. Keep server upload authentication strict and derive owner UID only from the verified token/session.
3. Define media access by resource type:
   - public/friends/private post visibility;
   - story visibility and expiry;
   - conversation membership for chat attachments;
   - profile/avatar visibility.
4. Implement durable media metadata and private B2 reads only after those policies are testable.
5. Add Firebase Emulator tests for both unverified and verified users, plus owner/non-owner and conversation-member/non-member media access.

## No changes made

No Firestore rules, Firebase configuration, account settings, user records, login behavior, or storage permissions were changed. This is an audit of the checked-in rules and current server code, not a claim that deployed Firebase rules were inspected or modified.

## New-account / unverified-email access map

A focused read of the current rule blocks confirms the signup blocker is not limited to one profile read:

| Collection / area | Current unverified-user result | Security boundary to preserve |
|---|---|---|
| `users_public/{uid}` | Own profile get/create denied because `isVerifiedUser()` is required by get and `isOwner()` | Own-UID access only; public profile fields and strict create/update allowlists |
| `users_private/{uid}` | Own get/create already use `isOwner()`, which currently requires verified email | Self-only PII and privacy settings |
| `nox_ids/{noxId}` | Lookup and claim creation denied | Unique claim must be atomic; no list access |
| `wallets/{uid}` | Own get/create use `isOwner()`; creation is limited to the initial 100 NXC state; updates require verified user | No client-controlled balance changes beyond the explicitly validated one-time bootstrap; all later credits/debits require ledger-linked constraints |
| `wallet_transactions/{txId}` | Read and create denied | Immutable ledger; server/admin-only financial authority must be maintained |
| `reward_claims/{claimId}` | Read/create denied | Idempotent claims; never allow replay or arbitrary credits |
| Social, content, chat, live, store, notifications and settings collections | Most reads/writes require `isVerifiedUser()` directly or through `isOwner()` | Each collection needs its own ownership, visibility, membership, and operation policy; no blanket signed-in bypass |
| `admins`, `admin_audit_logs`, admin-only writes | Admin paths still depend on verified-user/admin checks | Never grant admin by client profile data or unverified email |

### Important bootstrap finding

The current new-profile client flow writes `users_public`, `users_private`, `wallets`, and a `wallet_transactions` welcome-bonus record from the browser. The current rules constrain some of these writes, but the application must not treat a client-side balance write as the financial source of truth. The registration redesign must separate identity/profile bootstrap from financial provisioning and must make any initial reward idempotent and server-authorized. No balance or ledger write was performed during this audit.

### Required emulator test cases before rules edits

1. Unverified new Firebase user can create/read only the minimum self-owned onboarding profile documents required to complete signup.
2. The same user cannot read another user's private profile, wallet, transactions, NOX ID private data, or conversation content.
3. Unverified users cannot access admin documents, admin logs, system controls, recharge/payout operations, or perform wallet updates/credits.
4. A new user's NOX ID claim is unique under concurrent attempts and cannot be reassigned.
5. Profile retries are idempotent and cannot reset an existing profile or wallet.
6. Verified users retain the existing allowed behavior.
7. Anonymous, expired, invalid-project, and unauthenticated requests remain denied.
8. Every changed collection has both positive and negative tests; a passing signup test alone is insufficient.

No rules, app code, user records, wallet balances, or deployed Firebase settings were changed by this supplemental review.


## Follow-up finding: client-controlled wallet bootstrap remains a release blocker

A focused review of the current rules and client bootstrap code found that:

- `wallets/{uid}` currently permits a verified owner to create a wallet when the client supplies exactly `balanceNxc: 100` and `totalEarnedNxc: 100`.
- `syncFirebaseUserToFirestore()` performs that wallet creation from the browser and also writes a `welcome_bonus` transaction directly from the browser.
- This is not a trusted or idempotent financial grant mechanism. A client-side rule that accepts a fixed initial balance still makes the client the authority that creates monetary state.
- The registration flow in `AuthGate.tsx` still calls the local `/api/v1/auth/register` endpoint; the Firebase email/password helpers are not wired into this form. The current local API account store is in-memory, so it is not a durable Firebase identity bridge.

### Required order before enabling Firebase email/password registration

1. Introduce a trusted server-side Firebase ID-token verification boundary. Do not trust a client-supplied UID.
2. Move profile bootstrap and NOX ID reservation behind validated, narrowly scoped operations. Enforce uniqueness atomically.
3. Create wallets and ledger entries only from a trusted server-side authority with idempotency. Never accept a client-provided starting balance or client-created welcome credit.
4. Decide the durable profile store and ensure Firebase UID mapping is consistent; do not mix the local in-memory account maps with Firebase Auth.
5. Keep unverified email accounts restricted. Do not globally weaken `isVerifiedUser()` or `isOwner()`; test every onboarding exception in the emulator.
6. Only after the above is implemented and tested should `AuthGate.tsx` switch registration/login from the local API to Firebase Auth.

No production rules were deployed or modified as part of this follow-up audit.
