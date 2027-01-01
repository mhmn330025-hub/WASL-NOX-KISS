// S3-compatible media storage configuration (DBByte selected).
// This module validates configuration only; actual upload signing/transport is
// implemented separately and must never expose the secret key to the browser.

export type MediaStorageProvider = 'local_disk' | 's3_compatible' | 'cloudflare_r2';

export interface MediaStorageConfig {
  provider: MediaStorageProvider;
  maxUploadMb: number;
  publicBaseUrl: string;
  bucketConfigured: boolean;
  allowedMimeTypes: readonly string[];
}

export const ALLOWED_MEDIA_MIME_TYPES = [
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'video/mp4', 'video/webm', 'audio/webm', 'audio/mpeg', 'audio/mp4',
] as const;

export function getMediaStorageConfig(
  env: Record<string, string | undefined> = process.env,
): MediaStorageConfig {
  const rawProvider = (env.MEDIA_STORAGE_PROVIDER || 'local_disk').trim().toLowerCase();
  const provider: MediaStorageProvider =
    rawProvider === 's3_compatible' || rawProvider === 'cloudflare_r2'
      ? rawProvider
      : 'local_disk';

  const bucketName = (env.MEDIA_BUCKET_NAME || env.R2_BUCKET_NAME || '').trim();
  const endpoint = (env.MEDIA_S3_ENDPOINT || env.R2_ENDPOINT || '').trim();
  const accessKey = (env.MEDIA_ACCESS_KEY_ID || env.R2_ACCESS_KEY_ID || '').trim();
  const secretKey = (env.MEDIA_SECRET_ACCESS_KEY || env.R2_SECRET_ACCESS_KEY || '').trim();

  return {
    provider,
    maxUploadMb: Math.max(1, Math.min(100, Number(env.MEDIA_UPLOAD_MAX_MB) || 25)),
    publicBaseUrl: (env.MEDIA_PUBLIC_BASE_URL || '/uploads').trim(),
    bucketConfigured:
      provider === 'local_disk' ||
      (provider === 'cloudflare_r2'
        ? Boolean(bucketName && endpoint && accessKey)
        : Boolean(bucketName && endpoint && accessKey && secretKey)),
    allowedMimeTypes: ALLOWED_MEDIA_MIME_TYPES,
  };
}
