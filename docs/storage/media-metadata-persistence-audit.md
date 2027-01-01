# Media metadata persistence — current architecture finding

Branch: `cleanup-demo-content`

## Verified from the current branch

- `src/services/noxData.ts` imports and uses Firebase client services; its upload helper obtains a Firebase ID token when available and calls `POST /api/v1/media/upload`.
- Existing application records (for example posts and stories) store media references as URL strings such as `mediaUrl`.
- `server/integrations/postgres.ts` explicitly describes itself as a readiness adapter with no active DB driver or production secrets. Its health result reports `configured_unverified` or `not_configured`, and `connection: not_tested`.
- `package.json` does not include a PostgreSQL driver or `firebase-admin`.
- Therefore the inspected branch does not establish an active server-side PostgreSQL persistence path, nor a server-side Firebase Admin path for media metadata.

## Consequence for B2

Do not create a Supabase media table or write media metadata there until the application’s intended source of truth is explicitly selected and its access rules are verified. The current frontend data path is Firestore, but the server upload route cannot safely write Firestore metadata using the current server dependencies.

## Safe next implementation sequence

1. Inspect the deployed Firestore security rules and the current record models for posts, stories, avatars, and chat attachments.
2. Select and implement one server-verifiable identity path for upload requests (Firebase ID token verification with Firebase Admin, or a separately verified local-session mechanism). Do not trust `ownerUid` supplied in the request body.
3. Add a server-side media metadata persistence adapter to the selected authoritative store, with ownership and resource association.
4. Define read authorization for each media class before enabling reads from the private B2 bucket.
5. Add S3-compatible B2 storage using the official AWS SDK, update the lockfile with a real package-manager install, and test the integration in CI.
6. Keep the existing `uploadMediaFile` return contract stable until all consumers and stored references have been migrated safely.

## Explicitly not done

No database, Firestore rules, user records, login behavior, upload route, B2 bucket visibility, or production secrets were changed. This document records the verified architecture boundary only.
