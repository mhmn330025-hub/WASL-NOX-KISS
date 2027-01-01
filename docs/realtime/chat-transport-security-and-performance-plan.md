# WASL NOX Chat Transport Security and Performance Plan

Status: repository audit and implementation plan only; no runtime code, database schema, RLS, or production settings changed.
Target branch: `cleanup-demo-content`
Date: 2027-01-01

## Verified current behavior

- The Express HTTP server and WebSocket server share the same Node.js HTTP server at `/ws`.
- The WebSocket connection currently starts with an empty server-side UID. The `auth:identify` event then accepts `uid`, display name, username, level, and avatar URL directly from the client and stores them in connection metadata. The server does not verify a Firebase ID token in this WebSocket handshake/event.
- The `chat:subscribe` event assigns the requested `convId` to the connection without checking that the authenticated user is a member of that conversation.
- The `chat:typing`, `chat:message`, message-edit, view-once, and call signaling events are gated mainly by the client-populated UID and subscribed conversation ID. In particular, `chat:message` broadcasts the client-supplied message object; this handler does not persist that message before broadcasting it.
- WebSocket clients and processed event IDs are held in process memory. This is not shared across multiple server instances and is not durable across restarts.
- In the Firebase-authenticated ChatModule path, conversation messages are separately fetched/subscribed through the Firebase client data service; the WebSocket is also used for typing and call signaling. The current UI sends `auth:identify` and `chat:subscribe` immediately after socket open, without waiting for a server-verified authentication acknowledgement.
- Existing Supabase conversation tables and policies are tied to Supabase Auth identities (`auth.uid()`) and existing profile/member UUIDs. Firebase UIDs must not be passed to those tables as if they were Supabase user IDs.
- The approved new-account architecture designates Firebase Auth + Firestore as the authority for new accounts. Supabase schemas, Auth, RLS, profiles, wallet identities, and financial data remain untouched in this rollout.

## Security and correctness requirements

1. Authenticate every WebSocket connection using a Firebase ID token verified by the backend for the configured Firebase project. Derive the UID and trusted profile attributes from the verified identity/server profile; never accept UID, email, verification status, role, level, or avatar as authentication claims from the client.
2. Require successful authentication before accepting any chat subscription, typing, message, edit, view-once, or call event. Return explicit `auth:ok` / `auth:error` acknowledgements and make the client wait for `auth:ok`.
3. Authorize conversation membership server-side on every subscribe and every conversation-scoped action. Reject unknown, inactive, blocked, or non-member access according to the app's reviewed policy.
4. Select one authoritative persistence path for new Firebase users' chat messages. Do not write Firebase UIDs into Supabase tables protected by `auth.uid()`; do not add a second competing message store or bypass RLS. The approved new-account decision currently leaves Supabase untouched, so any Supabase identity bridge or schema/RLS change requires a separate reviewed design and explicit approval.
5. Persist and validate a message before broadcasting it. Server assigns message ID, sender UID, timestamp, and allowed fields. Enforce payload size, supported message kinds, attachment ownership, reply target membership, rate limits, and idempotency. Broadcast only the server-confirmed persisted record.
6. Apply the same authorization and persistence discipline to edits, view-once events, and call records. A client-supplied call ID must not be allowed to mutate another conversation's call.
7. Keep low-latency UI behavior with optimistic display and an acknowledgement/reconciliation protocol. A message is not considered delivered/persisted until the server confirms it; reconnect recovery must fetch missed messages from the authoritative store.
8. For horizontal scale, move cross-instance fanout/presence coordination to a shared transport (Redis adapter/pub-sub or equivalent) only after the single-instance auth, persistence, and authorization contract is correct. Keep durable messages in the selected database, not Redis.
9. Add integration tests for invalid/expired/wrong-project tokens, unauthenticated events, non-member subscribe/send/edit/call attempts, forged sender fields, duplicate event IDs, oversized payloads, persistence failure (no broadcast), reconnect recovery, and multi-instance fanout.
10. Measure p50/p95/p99 message acknowledgement and delivery latency, connection count, event-loop delay, database query latency, reconnect rate, and memory usage under progressive load. Do not claim a 50,000-user capacity until load tests demonstrate it.

## Implementation gates

- Hosting provider and its server-side secret manager must be confirmed before activating Firebase Admin credentials. Do not put credentials in Git or chat.
- The existing Firebase/Firestore new-account design remains the approved identity authority. Do not alter Supabase Auth, RLS, schemas, profiles, wallet tables, or balances as part of this work.
- Before implementing message persistence, explicitly settle and approve the authoritative message store and membership source for new Firebase users. The current Firebase client message path and server WebSocket relay must be reconciled without creating duplicate messages.
- No production database, Firestore rules, Supabase RLS, account, wallet, or deployment changes are authorized by this audit.

## Recommended sequence

1. Confirm hosting/runtime and secure secret injection.
2. Implement server-side Firebase token verification for WebSocket connections and wait-for-auth client handshake.
3. Define the authoritative conversation membership and message persistence contract for new Firebase accounts.
4. Implement server-authoritative message validation, persistence, acknowledgements, and reconnect recovery with emulator/integration tests.
5. Secure typing, edits, view-once, and call signaling using the same authorization boundary.
6. Add shared Redis fanout/presence when the app is ready to run multiple server instances.
7. Run progressive load and failure-recovery tests before deployment.
