# WASL NOX — AppDeploy Chat Realtime Migration

## Status

Architecture and migration plan only. No production deployment, Firebase changes, Supabase changes, or client transport changes are performed by this document.

Target branch: `cleanup-demo-content`.

## Current implementation verified

- The mobile client currently opens a raw WebSocket at `/ws` in `src/components/ChatModule.tsx`.
- It authenticates that socket with a Firebase ID token, then sends `chat:subscribe` for the active conversation.
- Durable conversation messages are already read and subscribed through Firebase client services. The server's `chat:message`, `chat:message_edit`, and `chat:message_view_once` WebSocket handlers intentionally do not persist or broadcast message bodies.
- The current Express server uses the `ws` package and a single WebSocket connection to multiplex chat, Agora call signaling, NOX KISS rooms, and live-room events.
- Chat typing and call signaling currently use in-process connection sets and in-memory call records. These are not shared across server instances and are lost on restart.
- The current server checks Firebase identity and Firestore conversation membership before chat subscription and chat events. These checks must not be weakened during migration.

## AppDeploy transport contract

- Backend HTTP handlers use `@appdeploy/sdk` router helpers and return JSON through the platform router.
- The mobile/frontend client uses `api` from `@appdeploy/client` for AppDeploy backend HTTP calls.
- Realtime clients use `ws.connect()`, wait for `conn.ready`, then subscribe through an HTTP route using `{ connection_id, entity_type, entity_id }`.
- The client consumes server events through `conn.onMessage`; it must not call `ws.subscribe`, `ws.publish`, or `ws.send` on the frontend SDK object.
- Backend code uses `ws.send(connection_id, payload)` to deliver events. Backend code must not call frontend `ws.connect()`.
- The AppDeploy realtime contract is not a drop-in raw `ws` server. Existing `WebSocketServer`, `wss.on('connection')`, and `ws.on('message')` handlers cannot be copied unchanged.

## Proposed chat transport

### Durable messages

Keep Firebase Firestore as the authoritative store for conversations, messages, edits, and view-once state. Do not duplicate durable message records in AppDeploy's realtime layer or in-memory maps.

### Realtime subscriptions

Use one logical entity type, `chat.conversation`, with the Firestore conversation ID as the entity ID. The backend subscription endpoint must:

1. Authenticate the request using the existing Firebase identity contract, not an AppDeploy user ID substituted for a Firebase UID.
2. Verify that the Firebase UID is a member of the requested conversation using a trusted server-side membership check.
3. Validate the supplied AppDeploy `connection_id` and the exact entity type/ID.
4. Store a bounded subscription mapping from conversation ID to connection IDs in AppDeploy's supported database.
5. Return success only after authorization and subscription persistence succeed.

The backend notifier must query the active connection IDs for the conversation and use AppDeploy backend `ws.send` to publish only authorized, minimal events. Stale connection IDs should be removed when delivery reports them as gone. Subscription records need expiry/cleanup so disconnected clients do not accumulate indefinitely.

### Event types

- `chat.typing`: ephemeral typing state only; never treat it as a durable message.
- `chat.call`: call invite/accept/reject/end signaling, scoped to a conversation and a server-validated call record.
- `chat.message_changed`: optional lightweight invalidation hint only. The client reloads or receives the authoritative update from Firestore; do not trust a client-supplied message object as authoritative.
- `chat.presence`: defer until a cross-instance presence model and expiry policy are specified.

### Client lifecycle

For every active conversation:

1. Render cached Firebase messages immediately when available.
2. Load the initial message page from Firestore.
3. Open an AppDeploy realtime connection and await `conn.ready`.
4. Subscribe to `chat.conversation` using the new `connection_id`.
5. Apply only events for the active conversation and reconcile durable message state from Firestore.
6. On conversation change, unsubscribe from that entity without disconnecting the shared socket.
7. Disconnect on logout/unmount.
8. On connection close/error, reconnect with bounded backoff, obtain a new connection ID, and re-subscribe. AppDeploy SDK does not automatically reconnect.

## Identity and authorization boundary

Firebase remains the identity provider for WASL NOX accounts. AppDeploy authentication must not silently replace Firebase Authentication, create a second user identity, or map AppDeploy user IDs into Firebase/Supabase user IDs.

Before implementation, AppDeploy backend routes need a verified way to validate Firebase ID tokens and read conversation membership. A public Firebase API key alone is not an admin credential. Never put Firebase service-account credentials in client code or source control; use AppDeploy's secret-entry workflow for backend-only credentials if Admin SDK access is required.

Do not weaken Firestore rules globally or change Supabase RLS policies as part of this migration.

## Migration sequence

1. **Contract and identity gate:** confirm how AppDeploy backend code can securely verify Firebase ID tokens and perform membership reads. Stop if this cannot be done safely.
2. **Backend adapter:** add isolated AppDeploy routes for subscribe, unsubscribe, typing, and call signaling. Keep existing Express routes untouched until parity tests pass.
3. **Subscription store:** implement bounded, expiring connection mappings with ownership checks and cleanup. Do not use process-local maps as the cross-instance source of truth.
4. **Client adapter:** add an AppDeploy transport adapter behind a feature flag. Keep Firebase message loading and Firestore listeners authoritative.
5. **Parity tests:** test member/non-member access, forged Firebase UID, expired token, invalid conversation ID, stale connection ID, reconnect/resubscribe, duplicate events, cross-conversation isolation, and call participant authorization.
6. **Performance tests:** measure connect-to-ready, subscribe latency, typing delivery, call signaling latency, reconnect time, and message render latency on mobile networks.
7. **Cutover:** only after all tests pass, route chat realtime traffic to AppDeploy. Preserve a rollback path. Do not remove the existing Express transport until the other multiplexed features (NOX KISS rooms and live events) have an approved destination and parity coverage.

## Explicitly out of scope for this chat migration

- Replacing Firebase Authentication.
- Migrating Supabase tables, wallet, balances, or transactions.
- Changing Backblaze B2 media storage.
- Replacing Agora media transport.
- Moving NOX KISS room state or live-room events without a separate migration plan.
- Creating a standalone WASL NOX website or changing the mobile app into a website.
- Claiming a 50,000-user capacity target without measured load-test evidence.

## Acceptance criteria

- No message loss or duplicate durable messages during reconnect.
- A non-member cannot subscribe, send typing events, or receive call signaling for a conversation.
- A client cannot impersonate another Firebase UID by editing request payloads.
- Conversation changes unsubscribe the old entity; the shared connection remains active.
- Reconnect obtains a new connection ID and restores subscriptions.
- Firestore remains authoritative for message history and message content.
- Cross-instance realtime delivery works without relying on one process's memory.
- Mobile performance is measured and documented before cutover.

## Verified implementation details and open platform gate (2027-01-01)

The following details were checked against the current `cleanup-demo-content` source and the AppDeploy SDK reference:

- `server.ts` currently verifies Firebase ID tokens through Firebase Identity Toolkit `accounts:lookup` using the project's Firebase Web API key. It does not currently use Firebase Admin SDK for this identity check.
- After identity lookup, chat membership is read from Firestore REST using the same Firebase ID token. The membership check is scoped to `conversations/{convId}/members/{uid}`, with the existing conversation creator/participant fallback. Do not replace this with an AppDeploy user ID.
- The client still opens a raw `WebSocket` at `/ws`, sends `auth:identify` with the Firebase ID token, waits for `auth:ok`, and then sends `chat:subscribe`. The durable messages continue to use Firestore listeners; WebSocket message/edit/view-once handlers do not persist or broadcast client-supplied message content.
- AppDeploy's documented backend realtime API exposes `ws.send(connection_id, payload)`. Its documented frontend API exposes `ws.connect()`, `conn.ready`, `conn.connectionId`, and event handlers. Subscriptions are created by a backend HTTP route; the SDK does not document a backend `ws.connect` or a server-side method to inspect the Firebase identity that owns a supplied `connection_id`.
- AppDeploy's built-in `requireAuth()` verifies AppDeploy-issued tokens, not Firebase ID tokens. It must not be used as a replacement for Firebase identity in WASL NOX.

### Mandatory connection-ownership gate

Before writing or enabling the AppDeploy subscription route, establish a documented, testable way to bind a Firebase-authenticated WASL NOX UID to the exact AppDeploy realtime `connection_id` that belongs to that client. Do not assume that an arbitrary client-supplied connection ID is authentic or unguessable, and do not persist or send private chat events until this binding is established. If AppDeploy has no supported ownership-binding mechanism, stop the realtime cutover and request a platform-supported solution rather than weakening authorization or adding AppDeploy login to WASL NOX.

### Current state

This remains an architecture-only migration plan. No AppDeploy app exists in the connected account at the time of this check, and no backend adapter or production deployment has been created. The existing Express/WebSocket transport remains in place.

## Migration gate decision

The current AppDeploy realtime reference documents:

- Frontend: `ws.connect()`, `conn.ready`, `conn.connectionId`, message/open/close/error handlers, and disconnect.
- Backend: `ws.send(connection_id | connection_ids, payload)`.
- Subscription creation: an application HTTP route receives `connection_id`, `entity_type`, and `entity_id`.
- Reconnection: the SDK does not reconnect automatically; the client must reconnect and subscribe again with the new connection ID.

The reviewed reference does not document a backend operation that authenticates or introspects the owner of a supplied connection ID, nor a client-to-server WebSocket message API for a challenge/response proof. AppDeploy `requireAuth()` authenticates AppDeploy identities, which are not WASL NOX Firebase UIDs. Therefore a route that trusts a client-supplied `connection_id` after separately verifying a Firebase token would still permit connection-ID substitution unless AppDeploy supplies an ownership proof or a supported binding mechanism.

**Decision: do not implement or deploy private chat subscriptions on this basis.** Keep the existing Firebase-authenticated Firestore listeners as the durable and currently authorized chat delivery path. Do not migrate private chat notifications, typing, call signaling, or other sensitive events to AppDeploy until connection ownership can be verified server-side.

### Required acceptance tests before cutover

1. A Firebase user cannot register or subscribe another user's connection ID.
2. A non-member cannot subscribe to a conversation, even with a valid Firebase token.
3. A revoked/expired Firebase token cannot keep receiving private events.
4. A reconnect creates a fresh connection ID and requires fresh authorization and subscription.
5. Unsubscribe and disconnect stop all further private event delivery.
6. Events are sent only to currently authorized members; no message body is copied into a client-controlled notification payload.
7. Firestore remains the source of truth; a reconnect reloads durable messages and deduplicates by message ID.
8. Load tests measure connection setup, event latency, reconnect behavior, and delivery failure rates before any production cutover.

This gate is a security requirement, not a completed migration. No AppDeploy app is present in the connected account, no source adapter has been deployed, and the existing mobile app transport has not been switched.
