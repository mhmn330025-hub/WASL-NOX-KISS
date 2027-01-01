# Realtime provider evaluation: Apinator

Date: 2027-01-01
Branch: `cleanup-demo-content`

## Decision

Do not make Apinator the primary private-chat transport yet. Keep the existing Express + `ws` implementation unchanged while evaluating a transport that supports the app's expected conversation/channel count.

## Verified Apinator free-tier limits

According to Apinator's official documentation and pricing page:

- 500 concurrent WebSocket connections per application.
- 500,000 messages per day.
- 100 channels per application.
- 500 presence members per channel.
- 500 client events per second.
- 256 KB maximum client WebSocket message size.
- One application region: EU or US.
- Private/presence channels and HMAC channel authorization are supported.

References:
- https://apinator.io/
- https://apinator.io/documentation/

## Why this blocks primary chat adoption

WASL NOX is a private messaging/social app. A design that assigns a separate private channel to each conversation or user can exceed the 100-channel allowance quickly. A single shared channel is not an acceptable workaround for private messages because it risks exposing event payloads across conversations unless a separate, rigorously verified recipient-filtering design is implemented.

The 500-connection limit is also a concurrency ceiling, not a guarantee for 50,000 monthly active users. It may be enough only if measured peak concurrency stays below the cap. The 500,000 daily-message allowance must be evaluated using actual message fan-out (one event delivered to multiple subscribers can consume multiple deliveries).

## Current repository facts

- The app already runs Express and a `ws` WebSocket server in `server.ts`.
- The frontend currently initializes Firebase client SDK / Firestore in `src/lib/firebase.ts`.
- `@apinator/client`, `@apinator/server`, and `firebase-admin` are not currently declared in `package.json`.
- No Apinator app credentials are available in the repository, and secrets must never be committed.

## Safe next step

1. Do not change production chat transport or install Apinator SDKs yet.
2. Measure expected peak concurrent users, active one-to-one conversations, group-room counts, and message fan-out.
3. Evaluate a transport with a channel model/limits suitable for many private conversations, or retain the existing WebSocket transport and load-test a suitable hosting plan.
4. If Apinator is retained for a limited feature (for example, non-sensitive broadcast events), isolate it from private message payloads and keep all authorization and message persistence on the backend.
5. Any later integration must be implemented behind a feature flag, use private-channel authorization, persist messages before publishing, and keep all server credentials in deployment environment secrets.

No runtime code, database, Firebase configuration, authentication flow, or user data was changed by this evaluation.
