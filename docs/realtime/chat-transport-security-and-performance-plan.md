# WASL NOX Chat Transport Security and Performance Plan

Status: repository audit and implementation plan only; no runtime code, database schema, RLS, or production settings changed.
Target branch: `cleanup-demo-content`
Date: 2027-01-01

## Verified current behavior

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
