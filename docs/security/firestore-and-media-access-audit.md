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
