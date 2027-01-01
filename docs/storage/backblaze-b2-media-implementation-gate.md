# Backblaze B2 media integration — implementation gate

Branch: `cleanup-demo-content`

## Current code facts

- `server.ts` serves `/uploads` from a local `uploads` directory using `express.static`.
- `POST /api/v1/media/upload` authenticates with `verifyAnyUserRequest`, validates an allow-listed MIME type and a size limit, writes the decoded bytes to local disk, and returns `/uploads/<uuid>.<ext>`.
- `src/services/noxData.ts` uploads media to that endpoint and returns the URL as a string. Existing callers therefore rely on a stable URL contract.
- The upload handler does not persist a media record, conversation association, access-control list, or durable object metadata.
- The B2 bucket `wasl-nox-media` is private. A private bucket alone does not make a public application proxy private: an unauthenticated proxy for a UUID URL would still expose the object to anyone who obtains that URL.
- Hostless environment variables can configure credentials, but adding them does not implement storage behavior.

## Required implementation design

1. Add the AWS S3 SDK dependencies using the package manager and commit both `package.json` and `package-lock.json` together.
2. Validate all required B2 settings at startup when `MEDIA_STORAGE_PROVIDER=s3_compatible`; never silently fall back to local disk in production.
3. Upload objects with server-generated opaque keys, explicit content type, and bounded payload size. Never accept an arbitrary bucket or object key from the client.
4. Keep B2 private. Do not return permanent public object URLs or expose the bucket credentials to the browser.
5. Before implementing media reads, establish authorization for each media class:
   - profile/avatar media: who may view it under the current profile visibility rules;
   - chat attachments: only authorized conversation members;
   - stories/reels/live media: the relevant visibility and expiry rules.
6. Persist a media metadata record (object key, owner UID, MIME type, size, created time, and the applicable resource/access reference) in the existing durable data store before relying on the object URL in messages or profiles.
7. Serve reads through an authenticated, authorization-checked application endpoint or short-lived signed URLs minted only after the same authorization check. Preserve existing client URL compatibility or migrate stored references deliberately.
8. Add tests for unauthorized reads, cross-user and cross-conversation access, missing objects, oversized uploads, malformed base64, unsupported MIME types, and B2 failures.

## Environment variables

Non-secret values for the current bucket:

- `MEDIA_STORAGE_PROVIDER=s3_compatible`
- `MEDIA_BUCKET_NAME=wasl-nox-media`
- `MEDIA_S3_ENDPOINT=https://s3.us-east-005.backblazeb2.com`
- `MEDIA_S3_REGION=us-east-005`
- `MEDIA_UPLOAD_MAX_MB=25`

Secrets belong only in Hostless secret storage:

- `MEDIA_ACCESS_KEY_ID`
- `MEDIA_SECRET_ACCESS_KEY`

Use a newly rotated, bucket-scoped application key. Do not reuse any key value previously pasted into chat.

## Gate / non-changes

This review deliberately does not change the upload route, static file serving, database schema, authentication, existing media references, Firebase, or production data. The current repository does not yet provide the durable per-media authorization contract needed to safely serve private B2 objects. Implementing a storage write alone would risk making existing media unreadable or accidentally public.
