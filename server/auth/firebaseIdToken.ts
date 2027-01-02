import { createPublicKey, verify as verifySignature, X509Certificate } from 'node:crypto';

export interface FirebaseIdTokenClaims {
  aud: string;
  iss: string;
  sub: string;
  user_id?: string;
  exp: number;
  iat: number;
  auth_time: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  [key: string]: unknown;
}

type CertificateMap = Record<string, string>;
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

let cachedCertificates: CertificateMap | null = null;
let certificatesExpireAt = 0;

function decodeBase64Url(value: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Malformed Firebase token encoding');
  return Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function decodeJsonSegment<T>(segment: string): T {
  return JSON.parse(decodeBase64Url(segment).toString('utf8')) as T;
}

async function getSigningCertificates(fetcher: FetchLike, now: number, forceRefresh = false): Promise<CertificateMap> {
  if (!forceRefresh && cachedCertificates && certificatesExpireAt > now) return cachedCertificates;
  const response = await fetcher(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) throw new Error('Firebase signing certificates unavailable');
  const body = await response.json() as CertificateMap;
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length === 0) {
    throw new Error('Firebase signing certificates invalid');
  }
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/i)?.[1] || 300);
  cachedCertificates = body;
  certificatesExpireAt = now + Math.max(60, Math.min(maxAge, 3600)) * 1000;
  return body;
}

export async function verifyFirebaseIdToken(
  token: string,
  projectId: string,
  options: { fetcher?: FetchLike; nowMs?: number } = {},
): Promise<FirebaseIdTokenClaims> {
  if (!projectId || !token || token.length > 12_000) throw new Error('Firebase token configuration invalid');
  const segments = token.split('.');
  if (segments.length !== 3) throw new Error('Malformed Firebase ID token');
  const header = decodeJsonSegment<{ alg?: string; kid?: string; typ?: string }>(segments[0]);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported Firebase token signing header');
  }
  const claims = decodeJsonSegment<FirebaseIdTokenClaims>(segments[1]);
  const now = options.nowMs ?? Date.now();
  const nowSeconds = Math.floor(now / 1000);
  if (
    claims.aud !== projectId ||
    claims.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof claims.sub !== 'string' ||
    claims.sub.length < 1 ||
    claims.sub.length > 128 ||
    claims.user_id !== undefined && claims.user_id !== claims.sub ||
    !Number.isFinite(claims.exp) ||
    !Number.isFinite(claims.iat) ||
    !Number.isFinite(claims.auth_time) ||
    claims.exp <= nowSeconds ||
    claims.iat < 0 ||
    claims.auth_time < 0 ||
    claims.exp <= claims.iat ||
    claims.exp - claims.iat > 3600 + 60 ||
    claims.iat > nowSeconds + 60 ||
    claims.auth_time > nowSeconds + 60 ||
    claims.auth_time > claims.iat + 60
  ) {
    throw new Error('Firebase ID token claims invalid');
  }

  const fetcher = options.fetcher ?? fetch;
  let certificates = await getSigningCertificates(fetcher, now);
  let certificate = certificates[header.kid];
  if (!certificate) {
    certificates = await getSigningCertificates(fetcher, now, true);
    certificate = certificates[header.kid];
  }
  if (!certificate) throw new Error('Unknown Firebase token signing key');

  const signingInput = Buffer.from(`${segments[0]}.${segments[1]}`, 'utf8');
  const signature = decodeBase64Url(segments[2]);
  const publicKey = certificate.includes('-----BEGIN CERTIFICATE-----')
    ? new X509Certificate(certificate).publicKey
    : createPublicKey(certificate);
  if (!verifySignature('RSA-SHA256', signingInput, publicKey, signature)) {
    throw new Error('Firebase ID token signature invalid');
  }
  return claims;
}

/** Test-only cache reset; does not affect application authentication semantics. */
export function resetFirebaseCertificateCacheForTests(): void {
  cachedCertificates = null;
  certificatesExpireAt = 0;
}
