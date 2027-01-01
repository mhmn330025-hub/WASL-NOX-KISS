# WebSocket chat security and scale readiness

Branch reviewed: `cleanup-demo-content`

## Current implementation observed

- `server.ts` creates a WebSocket server on the existing HTTP server.
- Chat events currently include `chat:subscribe`, `chat:typing`, `chat:message`, message edit/view-once events, and call signaling.
- `broadcastToChat` broadcasts to clients whose in-memory `chatConvId` matches.
- `chat:subscribe` currently assigns the client-supplied conversation ID directly to `meta.chatConvId`.
- `auth:identify` currently trusts client-supplied `uid`, display name, username, level, and avatar. It does not verify a Firebase ID token.
- Chat message/edit/view-once/call events currently broadcast without checking conversation membership in a persistent source.
- The reviewed chat message event broadcasts the supplied message payload; this handler does not persist it to Supabase.
- WebSocket client metadata and room state are process-local. Multiple server instances would not share subscriptions or room state without a shared pub/sub layer.

## Security blockers — do not expose as production-ready

1. Authenticate the WebSocket handshake or first auth message with a Firebase ID token verified server-side using Firebase Admin.
2. Derive the UID and trusted profile fields from the verified token / trusted server-side profile. Never accept the UID or privilege fields as authoritative client input.
3. Before subscribing, verify that the authenticated UID is an active member of the requested conversation using the authoritative database.
4. Re-check membership/authorization for every chat mutation and call signaling event; do not rely solely on a previously supplied conversation ID.
5. Persist messages to the authoritative database before broadcasting. Use server-generated IDs/timestamps and idempotency keys; return/broadcast the committed record.
6. Add per-user and per-connection rate limits, payload size limits, schema validation, and safe handling for malformed/oversized messages.
7. Add tests for unauthenticated connections, forged UIDs, non-member subscriptions, cross-conversation broadcasts, duplicate message events, and reconnect behavior.

## Scale considerations for 50,000 monthly active users

- 50,000 MAU is not a concurrency target. Capacity depends on peak concurrent sockets, message rate, fan-out, payload size, retention, and geographic latency.
- The current in-memory broadcast scans the connected-client set for each chat event. This is simple for one instance but becomes costly as connections grow and does not work across instances.
- For horizontal scaling, introduce a shared pub/sub or managed realtime layer only after load testing and cost review. Keep durable message storage separate from ephemeral fan-out.
- Define measurable load-test targets (peak concurrent connections, messages/second, p95 delivery latency, reconnect rate, and resource headroom) before claiming capacity.

## Scope and safeguards

- This is a read-only audit note. No application code, database, Firebase project, secrets, existing accounts, wallet balances, or production settings were changed.
- No old accounts are imported, matched, or approved.
- Firebase Authentication remains the intended identity provider. Firebase Admin is not configured in this branch yet.
- Do not add a service-account JSON file or credentials to Git. Configure credentials only through the selected host's secret manager after the host and deployment method are approved.
- Do not claim build/test success; no build or test runner was executed as part of this review.

## Recommended implementation order

1. Confirm the backend deployment target and its secret-management mechanism.
2. Add Firebase Admin with a reproducible package install and lockfile update.
3. Implement token verification for WebSocket authentication and trusted metadata.
4. Implement server-side conversation membership authorization.
5. Connect message persistence to the existing authoritative schema after reviewing the exact table/RPC contracts.
6. Add rate limits, payload validation, observability, and automated tests.
7. Run build, typecheck, tests, and realistic load tests before production approval.

## Client-side WebSocket authentication contract — follow-up review

Reviewed client files: `src/components/ChatModule.tsx`, `src/services/noxData.ts`, and `src/components/AuthGate.tsx`.

- `ChatModule.tsx` opens `/ws` and, on `open`, sends `auth:identify` with UID, display name, and username only. It does not send an Authorization header (the browser WebSocket constructor does not support arbitrary request headers) or a token in the auth message.
- The same handler sends `chat:subscribe` immediately after `auth:identify`, without waiting for a server-authenticated acknowledgement. The server must not accept the subscription until authentication succeeds.
- `getClientAuthToken(sessionToken)` in `src/services/noxData.ts` returns the supplied session token first; only when none is supplied does it attempt `auth.currentUser?.getIdToken()`. This helper is used for HTTP calls, but is not currently used by the WebSocket connection.
- Local registration/login in `AuthGate.tsx` receives a local API token and sets `authMode: 'local_api'`. Google sign-in calls the Firebase popup flow. Therefore the eventual WebSocket auth contract must explicitly distinguish Firebase ID tokens from local API session tokens; do not assume they are interchangeable or silently accept one as the other.
- A compatible migration needs a deliberate token envelope/type (for example, an explicit auth mode plus token), server-side verification for each supported mode, and an authenticated acknowledgement before subscribing. For Firebase mode, obtain a fresh Firebase ID token from the signed-in Firebase user. For local API mode, verify the existing local session using the server's existing session mechanism. Keep current login behavior unchanged until both modes and all WebSocket consumers (chat, live, and kiss) are tested.
- Do not pass client-supplied UID/profile/role fields as identity proof. After verification, derive identity and trusted fields on the server. Do not add a permissive fallback for missing or invalid tokens.

This follow-up is a code-contract review only. No source code, authentication behavior, database, Firebase configuration, secrets, or production settings were changed.
