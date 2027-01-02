import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { resetFirebaseCertificateCacheForTests, verifyFirebaseIdToken } from '../server/auth/firebaseIdToken';

const PROJECT_ID = 'wasl-nox-test-project';
const NOW = 1_800_000_000_000;
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

function makeToken(overrides: Record<string, unknown> = {}, kid = 'test-key'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })).toString('base64url');
  const claims = Buffer.from(JSON.stringify({
    aud: PROJECT_ID,
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    sub: 'firebase-user-123',
    user_id: 'firebase-user-123',
    exp: Math.floor(NOW / 1000) + 3600,
    iat: Math.floor(NOW / 1000) - 10,
    auth_time: Math.floor(NOW / 1000) - 20,
    email: 'new-user@example.com',
    email_verified: false,
    ...overrides,
  })).toString('base64url');
  const input = `${header}.${claims}`;
  const signature = sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url');
  return `${input}.${signature}`;
}

function certFetcher() {
  return async () => new Response(JSON.stringify({ 'test-key': publicPem }), {
    status: 200,
    headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' },
  });
}

describe('Firebase ID token verification', () => {
  it('accepts a valid signed token even when email is not verified', async () => {
    resetFirebaseCertificateCacheForTests();
    const claims = await verifyFirebaseIdToken(makeToken(), PROJECT_ID, { fetcher: certFetcher(), nowMs: NOW });
    assert.equal(claims.sub, 'firebase-user-123');
    assert.equal(claims.email_verified, false);
  });

  it('rejects invalid signatures', async () => {
    resetFirebaseCertificateCacheForTests();
    const token = makeToken();
    const [header, payload, signature] = token.split('.');
    const changedPayload = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')), email: 'attacker@example.com' })).toString('base64url');
    const tampered = `${header}.${changedPayload}.${signature}`;
    await assert.rejects(() => verifyFirebaseIdToken(tampered, PROJECT_ID, { fetcher: certFetcher(), nowMs: NOW }));
  });

  it('rejects wrong audience, issuer, and expired tokens', async () => {
    for (const overrides of [
      { aud: 'another-project' },
      { iss: 'https://securetoken.google.com/another-project' },
      { exp: Math.floor(NOW / 1000) - 1 },
    ]) {
      resetFirebaseCertificateCacheForTests();
      await assert.rejects(() => verifyFirebaseIdToken(makeToken(overrides), PROJECT_ID, { fetcher: certFetcher(), nowMs: NOW }));
    }
  });

  it('rejects future or internally inconsistent time claims', async () => {
    for (const overrides of [
      { iat: Math.floor(NOW / 1000) + 120 },
      { auth_time: Math.floor(NOW / 1000) + 120 },
      { auth_time: Math.floor(NOW / 1000) + 20, iat: Math.floor(NOW / 1000) - 100 },
      { exp: Math.floor(NOW / 1000) + 7200 },
      { exp: Math.floor(NOW / 1000) - 20, iat: Math.floor(NOW / 1000) - 10 },
    ]) {
      resetFirebaseCertificateCacheForTests();
      await assert.rejects(() => verifyFirebaseIdToken(makeToken(overrides), PROJECT_ID, { fetcher: certFetcher(), nowMs: NOW }));
    }
  });

  it('rejects unknown signing keys', async () => {
    resetFirebaseCertificateCacheForTests();
    const unknownKid = makeToken({}, 'other-key');
    await assert.rejects(() => verifyFirebaseIdToken(unknownKid, PROJECT_ID, { fetcher: certFetcher(), nowMs: NOW }));
  });
});
