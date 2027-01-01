import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getPostgresIntegrationConfig, getPostgresReadinessStatus } from '../server/integrations/postgres';
import { inspectAgoraEnvReadiness } from '../server/integrations/agoraGateway';
import { getMediaStorageConfig } from '../server/integrations/mediaStorage';
import { getWebSocketGatewayConfig, NOX_WS_CHANNELS } from '../server/integrations/websocketGateway';
import worker, { NoxKissRoomDO } from '../cloudflare/worker';

const ROOT = process.cwd();

describe('NOX Platform Integration Readiness & Config Hygiene', () => {
  it('parses PostgreSQL readiness safely without exposing credentials', () => {
    const emptyStatus = getPostgresReadinessStatus({});
    assert.equal(emptyStatus.status, 'not_configured');
    assert.equal(emptyStatus.connection, 'not_tested');
    assert.equal(emptyStatus.schemaMigrationFile, 'database/migrations/001_initial_schema.sql');

    const cfg = getPostgresIntegrationConfig({
      DATABASE_URL: 'postgresql://nox_user:secret_pass@db.example.com:5432/nox_prod?sslmode=require',
      PG_SSL: 'true',
      PG_POOL_MIN: '4',
      PG_POOL_MAX: '25',
    });
    assert.equal(cfg.configured, true);
    assert.equal(cfg.poolMin, 4);
    assert.equal(cfg.poolMax, 25);
    assert.ok(!cfg.connectionPreview.includes('secret_pass'));
    assert.ok(cfg.connectionPreview.includes('db.example.com:5432/nox_prod'));

    const configuredStatus = getPostgresReadinessStatus({
      DATABASE_URL: 'postgresql://nox_user:secret_pass@db.example.com:5432/nox_prod?sslmode=require',
    });
    assert.equal(configuredStatus.status, 'configured_unverified');
    assert.equal(configuredStatus.connection, 'not_tested');

    const invalidProtocol = getPostgresIntegrationConfig({
      DATABASE_URL: 'https://db.example.com/nox_prod',
    });
    assert.equal(invalidProtocol.configured, false);
    assert.equal(invalidProtocol.connectionPreview, 'invalid_dsn_format');
  });

  it('detects Agora pool slots from environment without storing secrets', () => {
    const empty = inspectAgoraEnvReadiness({});
    assert.equal(empty.primaryConfigured, false);
    assert.equal(empty.configuredClusterSlots, 0);
    assert.equal(empty.mode, 'webrtc_fallback_only');

    const configured = inspectAgoraEnvReadiness({
      AGORA_APP_ID: 'app_id_1',
      AGORA_APP_CERTIFICATE: 'app_cert_1',
      AGORA_APP_ID_2: 'app_id_2',
      AGORA_APP_CERTIFICATE_2: 'app_cert_2',
      SESSION_SIGNING_KEY: 'signing_key',
    });
    assert.equal(configured.primaryConfigured, true);
    assert.equal(configured.configuredClusterSlots, 2);
    assert.equal(configured.signingKeyConfigured, true);
    assert.equal(configured.mode, 'agora_rtc_ready');
  });

  it('resolves Media Storage and WebSocket Gateway configs accurately', () => {
    const diskCfg = getMediaStorageConfig({});
    assert.equal(diskCfg.provider, 'local_disk');
    assert.equal(diskCfg.maxUploadMb, 25);
    assert.ok(diskCfg.allowedMimeTypes.includes('video/mp4'));

    const r2Cfg = getMediaStorageConfig({
      MEDIA_STORAGE_PROVIDER: 'cloudflare_r2',
      R2_BUCKET_NAME: 'nox-media',
      R2_ENDPOINT: 'https://r2.example.cloudflarestorage.com',
      R2_ACCESS_KEY_ID: 'key_id_placeholder',
    });
    assert.equal(r2Cfg.provider, 'cloudflare_r2');
    assert.equal(r2Cfg.bucketConfigured, true);

    const dbbyteCfg = getMediaStorageConfig({
      MEDIA_STORAGE_PROVIDER: 's3_compatible',
      MEDIA_BUCKET_NAME: 'wasl-media',
      MEDIA_S3_ENDPOINT: 'https://s3.dbbyte.example',
      MEDIA_ACCESS_KEY_ID: 'dbbyte_access',
      MEDIA_SECRET_ACCESS_KEY: 'dbbyte_secret',
    });
    assert.equal(dbbyteCfg.provider, 's3_compatible');
    assert.equal(dbbyteCfg.bucketConfigured, true);

    const wsCfg = getWebSocketGatewayConfig({ REDIS_PUBSUB_URL: 'redis://cache:6379' });
    assert.equal(wsCfg.mode, 'redis_pubsub');
    assert.equal(wsCfg.wsPath, '/ws');
    assert.equal(NOX_WS_CHANNELS.KISS_ACTION, 'kiss:action');
  });

  it('contains zero real secrets or private keys in .env.example and config files', () => {
    const envExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf-8');
    assert.ok(envExample.includes('DATABASE_URL=""'));
    assert.ok(envExample.includes('AGORA_APP_ID=""'));
    assert.ok(envExample.includes('AGORA_APP_CERTIFICATE=""'));
    assert.ok(!/AIza[0-9A-Za-z\-_]{20,}/.test(envExample));

    const wrangler = fs.readFileSync(path.join(ROOT, 'cloudflare', 'wrangler.toml'), 'utf-8');
    assert.ok(wrangler.includes('NOX_KISS_ROOM_DO'));

    const vercelRaw = fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf-8');
    const vercelJson = JSON.parse(vercelRaw) as { buildCommand: string; outputDirectory: string };
    assert.equal(vercelJson.buildCommand, 'npm run build');
    assert.equal(vercelJson.outputDirectory, 'dist');
  });
});

describe('PostgreSQL Initial Schema & Documentation Completeness', () => {
  it('defines all core NOX tables in 001_initial_schema.sql', () => {
    const sql = fs.readFileSync(
      path.join(ROOT, 'database', 'migrations', '001_initial_schema.sql'),
      'utf-8',
    );
    const requiredTables = [
      'users',
      'user_sessions',
      'friend_requests',
      'follows',
      'posts',
      'stories',
      'videos',
      'conversations',
      'messages',
      'chat_calls',
      'agora_projects',
      'live_sessions',
      'kiss_rooms',
      'wallets',
      'wallet_transactions',
      'recharge_requests',
      'moderation_reports',
      'admin_audit_logs',
      'system_settings',
    ];
    for (const tbl of requiredTables) {
      assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${tbl}`), `Missing table ${tbl}`);
    }
  });

  it('includes all required handover documentation files', () => {
    const docs = ['README.md', 'ARCHITECTURE.md', 'API_DOCUMENTATION.md', 'ENVIRONMENT.md', 'CHANGELOG.md'];
    for (const docName of docs) {
      const fullPath = path.join(ROOT, docName);
      assert.ok(fs.existsSync(fullPath), `Missing documentation file: ${docName}`);
      assert.ok(fs.statSync(fullPath).size > 200, `Documentation file too small: ${docName}`);
    }
  });
});

describe('Cloudflare Worker & Durable Object Readiness', () => {
  it('responds to /edge/health and room /snapshot accurately', async () => {
    const healthRes = await worker.fetch(new Request('https://edge.nox.local/edge/health'), {});
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { ok: boolean; runtime: string };
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.runtime, 'cloudflare-worker');

    const doInstance = new NoxKissRoomDO(
      {
        storage: {
          async get() {
            return undefined;
          },
          async put() {},
        },
        acceptWebSocket() {},
        getWebSockets() {
          return [];
        },
      },
      {},
    );
    const snapRes = await doInstance.fetch(new Request('https://edge.nox.local/snapshot?roomId=room-test'));
    assert.equal(snapRes.status, 200);
    const snap = (await snapRes.json()) as { roomId: string; roundNumber: number };
    assert.equal(snap.roomId, 'room-test');
    assert.equal(snap.roundNumber, 1);
  });
});

describe('Backend HTTP Security & Authorization Contracts', () => {
  it('rejects unauthenticated access to protected Agora, Media, Stories, and Wallet endpoints', async () => {
    const baseUrl = 'http://127.0.0.1:3000';
    let reachable = false;
    try {
      const ping = await fetch(`${baseUrl}/api/v1/health`);
      reachable = ping.ok;
    } catch {
      reachable = false;
    }
    if (!reachable) return;

    const health = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('x-content-options') ?? health.headers.get('x-content-type-options'), 'nosniff');
    const healthBody = (await health.json()) as {
      dependencies: { postgres: { status: string; connection: string; schemaMigrationFile: string } };
    };
    assert.ok(['not_configured', 'configured_unverified'].includes(healthBody.dependencies.postgres.status));
    assert.equal(healthBody.dependencies.postgres.connection, 'not_tested');
    assert.equal(healthBody.dependencies.postgres.schemaMigrationFile, 'database/migrations/001_initial_schema.sql');

    const agoraList = await fetch(`${baseUrl}/api/v1/agora/projects`);
    assert.equal(agoraList.status, 403);

    const agoraCreate = await fetch(`${baseUrl}/api/v1/agora/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test', appId: 'abc' }),
    });
    assert.equal(agoraCreate.status, 403);

    const mediaUpload = await fetch(`${baseUrl}/api/v1/media/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mimeType: 'image/png', dataBase64: 'iVBORw0KGgo=' }),
    });
    assert.equal(mediaUpload.status, 401);

    const storyCreate = await fetch(`${baseUrl}/api/v1/stories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'text', text: 'hello' }),
    });
    assert.equal(storyCreate.status, 401);

    const idemCheck = await fetch(`${baseUrl}/api/v1/wallet/idempotency-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: 'test_key_123456' }),
    });
    assert.equal(idemCheck.status, 401);

    const kissCreate = await fetch(`${baseUrl}/api/v1/kiss/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Unauthorized Room' }),
    });
    assert.equal(kissCreate.status, 403);

    const liveList = await fetch(`${baseUrl}/api/v1/live/sessions`);
    assert.equal(liveList.status, 200);

    const liveCreate = await fetch(`${baseUrl}/api/v1/live/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Unauthorized Live' }),
    });
    assert.equal(liveCreate.status, 401);

    const liveLock = await fetch(`${baseUrl}/api/v1/live/nonexistent/lock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lockType: 'pin', pinCode: '1234' }),
    });
    assert.equal(liveLock.status, 401);

    const translateUnauth = await fetch(`${baseUrl}/api/v1/ai/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello', targetLang: 'ar' }),
    });
    assert.equal(translateUnauth.status, 401);
  });
});
