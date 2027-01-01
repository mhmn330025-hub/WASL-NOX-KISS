# WASL NOX Chat Transport Security and Performance Plan

Status: development-branch implementation and security plan; no production deployment, production Firestore rules, database schema, Supabase RLS, or financial data changed.
Target branch: `cleanup-demo-content`
Date: 2027-01-01

## Pre-change audit findings

- The Express HTTP server and WebSocket server share the same Node.js HTTP server at `/ws`.
- The WebSocket connection currently starts with an empty server-side UID. The `auth:identify` event then accepts `uid`, display name, username, level, and avatar URL directly from the client and stores them in connection metadata. The server does not verify a Firebase ID token in this WebSocket handshake/event.
- The `chat:subscribe` event assigns the requested `convId` to the connection without checking that the authenticated user is a member of that conversation.
- The `chat:typing`, `chat:message`, message-edit, view-once, and call signaling events are gated mainly by the client-populated UID and subscribed conversation ID. The WebSocket `chat:message` handler broadcasts the client-supplied message object; it is a relay and does not itself persist messages.
- The Firebase-authenticated ChatModule path already persists messages directly to Firestore using `sendChatMessage()` (`addDoc(conversations/{convId}/messages)`) and listens through Firestore snapshots. The WebSocket relay is currently supplemental for typing/call signaling and a message notification relay; it must not be changed to write a second copy of Firestore messages.
- The current ChatModule sends `auth:identify` and `chat:subscribe` immediately after socket open, without waiting for a server-verified authentication acknowledgement. The WebSocket identity message contains profile fields but no token.
- Firestore rules define `isVerifiedUser()` as signed-in AND `request.auth.token.email_verified == true`. Conversation reads, membership, message creation, and message updates all require `isVerifiedUser()`.
- The approved product decision is to allow registration without email verification. Therefore, a newly registered unverified Firebase user is currently blocked by Firestore conversation/message rules. This is a release-blocking policy mismatch; do not work around it by weakening rules globally or by trusting the WebSocket client.
- Existing Supabase conversation tables and policies are tied to Supabase Auth identities (`auth.uid()`) and existing profile/member UUIDs. Firebase UIDs must not be passed to those tables as if they were Supabase user IDs.
- The approved new-account architecture designates Firebase Auth + Firestore as the authority for new accounts. Supabase schemas, Auth, RLS, profiles, wallet identities, and financial data remain untouched in this rollout.

## Security and correctness requirements

1. Authenticate every WebSocket connection using a Firebase ID token verified by the backend for the configured Firebase project. The existing HTTP helper verifies Firebase ID tokens through Identity Toolkit `accounts:lookup`; reuse a shared verifier or Firebase Admin after secure host secrets are available. Derive UID and trusted profile attributes from the verified identity/server profile; never accept UID, email, verification status, role, level, or avatar as authentication claims from the client.
2. Require successful authentication before accepting any chat subscription, typing, message relay, edit, view-once, or call event. Return explicit `auth:ok` / `auth:error` acknowledgements and make the client wait for `auth:ok`.
3. Authorize conversation membership server-side on every subscribe and every conversation-scoped action. The authoritative membership source must be the existing Firestore conversation and members documents for Firebase users; do not trust a client-supplied conversation ID alone.
4. Keep Firestore as the single durable message store for the current Firebase chat path. Preserve `sendChatMessage()` and Firestore snapshot recovery. Do not add a duplicate Supabase message store, write Firebase UIDs into Supabase tables protected by `auth.uid()`, or have the WebSocket relay persist a second message copy.
5. Resolve the unverified-email rules conflict through a narrowly scoped, security-reviewed Firestore rules design that permits only the minimum safe operations for authenticated new users. Keep private data, admin operations, wallet/ledger, rewards, and privileged writes protected. Add emulator tests before any rules change; do not deploy rules without explicit approval.
6. For message relays, validate that the persisted Firestore message belongs to the authenticated sender and authorized conversation before broadcasting. The server should use a trusted message record or a narrowly scoped server-authorized event contract; ignore client-supplied sender UID/name/timestamp/role fields. If the WebSocket is only a notification relay, Firestore remains the source of truth and reconnect recovery remains the Firestore query/snapshot path.
7. Apply the same authorization discipline to edits, view-once events, and call records. A client-supplied call ID must not be allowed to mutate another conversation's call.
8. Enforce payload size, supported event schemas, rate limits, and idempotency. Keep low-latency UI behavior with optimistic display and acknowledgement/reconciliation; a UI optimistic message is not durable until Firestore confirms it.
9. WebSocket clients and processed event IDs are currently held in process memory. For horizontal scale, move cross-instance fanout/presence coordination to shared transport (Redis pub/sub or equivalent) only after identity and membership checks are correct. Keep durable messages in Firestore, not Redis.
10. Add integration/emulator tests for invalid/expired/wrong-project tokens, unauthenticated events, non-member subscribe/relay/edit/call attempts, forged sender fields, duplicate event IDs, oversized payloads, relay failure, reconnect recovery, and multi-instance fanout.
11. Measure p50/p95/p99 message persistence, acknowledgement and delivery latency, connection count, event-loop delay, Firestore query latency, reconnect rate, and memory usage under progressive load. Do not claim a 50,000-user capacity until load tests demonstrate it.

## Implementation gates

- Hosting provider and its server-side secret manager must be confirmed before activating Firebase Admin credentials. Do not put credentials in Git or chat.
- The Firebase/Firestore new-account design remains the approved identity authority and Firestore remains the current chat persistence path. Do not alter Supabase Auth, RLS, schemas, profiles, wallet tables, or balances as part of this work.
- The no-email-verification product decision and current Firestore `isVerifiedUser()` gate must be reconciled through emulator-tested, narrowly scoped rules. This is a required dependency before newly registered users can use Firestore chat.
- No production database, Firestore rules, Supabase RLS, account, wallet, or deployment changes are authorized by this audit.

## Recommended sequence

1. Confirm hosting/runtime and secure secret injection.
2. Implement server-side Firebase token verification for WebSocket connections and wait-for-auth client handshake.
3. Add emulator coverage for unverified-user chat access and design the narrow rules correction without changing private/wallet/admin permissions.
4. Implement Firestore-backed conversation membership checks for WebSocket subscriptions and all chat relay/call events.
5. Keep Firestore as the only durable message store; validate relays against committed Firestore records and retain Firestore snapshot reconnect recovery.
6. Secure typing, edits, view-once, and call signaling using the same authorization boundary.
7. Add shared Redis fanout/presence when the app is ready to run multiple server instances.
8. Run progressive load and failure-recovery tests before deployment.

## Scoped Firestore rules change (development branch only)

- The conversation document, member-document read/create/list operations, and message read/create/update/delete operations now require a signed-in Firebase user plus the existing conversation-membership and field-validation checks; they no longer require `email_verified == true`.
- A user may update only their own conversation-member `muted` boolean while signed in. The rule still restricts the update to that one field and does not allow editing another member's record.
- `isVerifiedUser()`, `isOwner()`, and `isAdmin()` remain unchanged globally. User-private records, wallet/ledger, rewards, NOX IDs, administrative actions, and all other non-chat rules retain their existing verification requirements.
- Emulator tests now cover an unverified member reading and sending a message, an unverified non-member being denied, another user's mute setting being protected, and the existing private/wallet/NOX ID restrictions.
- This change is committed only to `cleanup-demo-content`. It has not been deployed to Firebase production. The emulator/CI result must be checked before treating the rules as validated.

## WebSocket hardening implemented on the development branch

- WebSocket server payload ceiling is set to 512 KiB.
- The server no longer trusts client-supplied UID, display name, username, level, or avatar in `auth:identify`. It requires an ID/session token and validates it through the existing server-side `verifyAnyUserRequest()` path before assigning the connection identity. Authentication must complete before any other WebSocket event is accepted.
- Authentication acknowledgements are now `auth:ok` and `auth:error`. The ChatModule obtains the current Firebase ID token (or local session token) and waits for `auth:ok` before attempting a chat subscription.
- Firebase chat subscriptions are accepted only after the server confirms the user's membership from Firestore using the user's ID token. Membership is rechecked at most every 10 seconds while chat-scoped events are active, avoiding a Firestore network round-trip for every typing event while bounding stale membership.
- WebSocket traffic is rate-limited per authenticated UID. Event IDs are namespaced by UID to prevent one user from suppressing another user's event by reusing an ID.
- Client-supplied chat message objects are no longer broadcast by WebSocket. Message persistence and delivery remain on Firestore snapshots. WebSocket message-edit and view-once relay events are also disabled; Firestore remains authoritative for those updates.
- Call accept/reject/end actions now require the call record to belong to the currently authorized conversation; only the callee can accept or reject a ringing call.
- These changes are development-branch code only. No production deployment or Firebase production rules change was performed.

## Remaining integration dependency

- The current email/password form in `AuthGate.tsx` still posts to the local `/api/v1/auth/register` and `/api/v1/auth/login` endpoints and creates `local_api` sessions; it has not yet been wired to the approved Firebase email/password functions. Local API sessions can authenticate general WebSocket traffic, but they are deliberately not permitted to subscribe to Firestore conversations because the server cannot prove Firestore membership for a local-only identity.
- Therefore, end-to-end Firestore chat over the secured WebSocket path for email/password accounts depends on completing the Firebase Auth integration and safe profile bootstrap. Google sign-in already uses Firebase, but its full account/profile bootstrap path must also be verified.
- Do not loosen this restriction to make local sessions appear to work. Complete Firebase Auth integration and tests first.

## Follow-up verification and financial fallback correction

- GitHub Actions run 49 completed successfully: TypeScript typecheck, production build, and the full test suite under the Firestore emulator all passed.
- Firestore Emulator Rules Tests run 13 completed successfully, including the unverified-member chat access and non-member self-join denial assertions.
- A separate safety issue was found in the Firebase offline fallback in `src/App.tsx`: it synthesized a local wallet object with 100 NXC when profile sync failed. That fallback has been removed. Offline/profile fallback must never invent wallet balances or welcome credits; wallet data must come from the trusted durable wallet source.
- The next email/password integration step is blocked on safe server-side profile bootstrap. Current Firestore rules intentionally prevent unverified users from creating protected profile/private/NOX ID documents, while the approved product decision does not require email verification. The backend currently has no Firebase Admin SDK/service-account credential configured, and the server host/secrets are not yet provisioned. Do not route around this by loosening profile, wallet, or NOX ID rules globally, or by creating local-only accounts. Provision a trusted server credential through the eventual host's secret manager, then implement and test an idempotent bootstrap endpoint with atomic NOX ID uniqueness and no wallet creation/credit.
