import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

const read = (path: string) => readFile(join(process.cwd(), path), 'utf8');

function routeBlock(source: string, method: string, route: string): string {
  const marker = `app.${method}('${route}'`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `route must exist: ${marker}`);
  const nextRoute = source.indexOf('\napp.', start + marker.length);
  return source.slice(start, nextRoute === -1 ? source.length : nextRoute);
}

test('canonical wallet endpoints derive user identity only from verified Firebase tokens', async () => {
  const source = await read('server.ts');
  for (const [method, route, downstream] of [
    ['post', '/api/v1/nxc-wallet/bootstrap', 'ensureNoxWelcomeWallet(uid)'],
    ['get', '/api/v1/nxc-wallet/me', 'getNoxWallet(uid)'],
    ['get', '/api/v1/nxc-wallet/transactions', 'getNoxWalletTransactions(uid, requestedLimit)'],
    ['get', '/api/v1/nxc-wallet/gifts/catalog', 'getNoxGiftCatalog()'],
    ['post', '/api/v1/nxc-wallet/gifts/send', 'sendNoxGift(senderUid'],
    ['post', '/api/v1/nxc-wallet/recharge/requests', 'createNoxRechargeRequest(uid'],
    ['get', '/api/v1/nxc-wallet/recharge/requests', 'getNoxRechargeRequests(uid'],
  ] as const) {
    const block = routeBlock(source, method, route);
    assert.match(block, /getVerifiedFirebaseUid\(req\)/, `${route} must verify Firebase identity`);
    assert.ok(block.indexOf('getVerifiedFirebaseUid(req)') < block.indexOf(downstream),
      `${route} must verify identity before accessing wallet data`);
    assert.doesNotMatch(block, /req\.body\s*\.?(?:uid|firebaseUid)/,
      `${route} must not trust a client-supplied user identity`);
  }
});

test('gift sender identity is bound to the Firebase token, not request JSON', async () => {
  const source = await read('server.ts');
  const block = routeBlock(source, 'post', '/api/v1/nxc-wallet/gifts/send');
  assert.match(block, /const senderUid = await getVerifiedFirebaseUid\(req\)/);
  assert.match(block, /sendNoxGift\(senderUid/);
  assert.match(block, /const \{ recipientUid, giftId, contextLabel, liveSessionId, idempotencyKey \} = req\.body/);
});

test('financial admin endpoints authenticate an admin before every privileged operation', async () => {
  const source = await read('server.ts');
  for (const [method, route, call] of [
    ['put', '/api/v1/nxc-wallet/admin/payment-settings', 'setNoxPaymentSettings('],
    ['get', '/api/v1/nxc-wallet/admin/recharge/requests', 'getNoxRechargeRequests('],
    ['post', '/api/v1/nxc-wallet/admin/recharge/review', 'reviewNoxRechargeRequest('],
  ] as const) {
    const block = routeBlock(source, method, route);
    assert.match(block, /verifyFinancialAdminRequest\(req\)/);
    assert.match(block, /if\s*\(!admin\.ok\s*\|\|\s*!admin\.uid\)/);
    assert.ok(block.indexOf('verifyFinancialAdminRequest(req)') < block.indexOf(call),
      `${route} must authenticate admin before privileged operation`);
  }

  const adminVerifier = source.slice(source.indexOf('async function verifyFinancialAdminRequest'));
  assert.match(adminVerifier, /claims\.email_verified\s*===\s*true/);
  assert.match(adminVerifier, /claims\.financial_admin\s*===\s*true/);
  assert.match(adminVerifier, /claims\.super_admin\s*===\s*true/);
  assert.match(adminVerifier, /doc\.fields\?\.active\?\.booleanValue\s*===\s*true/);
});

test('legacy Firestore financial callables remain fail-closed', async () => {
  const source = await read('functions/src/index.ts');
  for (const name of [
    'submitOrangeCashRecharge',
    'reviewOrangeCashRecharge',
    'submitCreatorPayout',
    'reviewCreatorPayout',
    'sendNoxGift',
    'purchaseNoxFrame',
    'upgradeNoxVip',
    'unlockPaidNoxVideo',
    'purchaseNoxStoreProduct',
    'claimNoxDailyCheckin',
    'updateNoxStoreOrderStatus',
  ]) {
    const start = source.indexOf(`export const ${name} = onCall(`);
    assert.notEqual(start, -1, `${name} callable must remain identifiable`);
    const end = source.indexOf('\n);', start);
    assert.notEqual(end, -1, `${name} callable must have a complete body`);
    const block = source.slice(start, end);
    assert.match(block, /rejectLegacyFirestoreWalletWrite\(\)/,
      `${name} must not mutate the legacy Firestore wallet`);
  }
});

test('NXC SQL RPCs are service-role-only and direct client execution is revoked', async () => {
  const migration = await read('database/migrations/002_nox_core_supabase_wallet.sql');
  for (const fn of ['nox_ensure_welcome_wallet(text)', 'nox_get_wallet(text)']) {
    assert.ok(migration.includes(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated`));
    assert.ok(migration.includes(`GRANT EXECUTE ON FUNCTION public.${fn} TO service_role`));
  }
  const gifts = await read('database/migrations/004_nox_atomic_gifts.sql');
  assert.match(gifts, /REVOKE ALL ON FUNCTION public\.nox_send_gift\([\s\S]*?FROM PUBLIC, anon, authenticated/);
  assert.match(gifts, /GRANT EXECUTE ON FUNCTION public\.nox_send_gift\([\s\S]*?TO service_role/);
});

test('all 50 catalog gifts stay inactive until final prices are approved', async () => {
  const migration = await read('database/migrations/005_nox_fifty_gifts.sql');
  assert.match(migration, /active=false, updated_at=now\(\)/);
  assert.match(migration, /UPDATE nox_core\.gift_catalog SET active=false/);
  const insertedRows = migration.match(/\('gift_[a-z0-9_]+', '[^']+', \d+, \d+, '[^']+', '[^']+', false\)/g) ?? [];
  assert.equal(insertedRows.length, 50, 'all 50 seeded gift rows must be inactive');
});

test('first-recharge bonus is granted only on approval and only once under wallet lock', async () => {
  const migration = await read('database/migrations/006_nox_core_recharge_workflow.sql');
  assert.match(migration, /IF v_wallet\.first_recharge_at IS NULL THEN\s+v_first_bonus := v_request\.base_nxc;/);
  assert.match(migration, /WHERE user_id=v_request\.user_id FOR UPDATE/);
  assert.match(migration, /first_recharge_at=COALESCE\(first_recharge_at,now\(\)\)/);
  assert.match(migration, /status='approved'[\s\S]*?credited_at=now\(\)/);
});

test('reward UI responses never synthesize or increment the canonical wallet balance', async () => {
  const source = await read('src/App.tsx');
  const start = source.indexOf('const handleRewardApplied = useCallback(');
  const end = source.indexOf('const syncCurrentFirebaseUser = useCallback(', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const block = source.slice(start, end);
  assert.doesNotMatch(block, /setWallet\s*\(/);
  assert.match(block, /loadWorkspaceData\(session\)/);
  assert.match(block, /Supabase is the only source of truth/);
});

test('legacy in-memory reward and store mutation routes are blocked before their handlers', async () => {
  const source = await read('server.ts');
  const guard = source.indexOf('const rejectPendingNxcMutation =');
  const rewardGuard = source.indexOf("app.post('/api/v1/rewards/claim', rejectPendingNxcMutation)");
  const rewardHandler = source.indexOf("app.post('/api/v1/rewards/claim', async");
  const storeGuard = source.indexOf("app.use('/api/v1/store/orders', rejectPendingNxcMutation)");
  const storeHandler = source.indexOf("app.post('/api/v1/store/orders',");
  assert.notEqual(guard, -1);
  assert.notEqual(rewardHandler, -1);
  assert.notEqual(storeGuard, -1);
  assert.ok(guard < rewardGuard && rewardGuard < rewardHandler,
    'reward mutation guard must precede the legacy claim handler');
  assert.ok(storeGuard < storeHandler || storeHandler === -1,
    'store order guard must precede any legacy order handler');
  assert.match(source.slice(guard, rewardHandler), /res\.status\(503\)/);
});

test('live gateway does not mint tokens with a predictable secret or claim RTC readiness', async () => {
  const server = await read('server.ts');
  const start = server.indexOf('function issueServerAgoraToken(');
  const end = server.indexOf("\napp.get('/api/v1/agora/projects'", start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const block = server.slice(start, end);
  assert.match(block, /const signingSecret = process\.env\.SESSION_SIGNING_KEY/);
  assert.match(block, /if \(!signingSecret\) return null/);
  assert.doesNotMatch(block, /nox-gateway-ephemeral-secret/);
  assert.match(block, /rtcMode: 'webrtc_room_sync'/);
  assert.match(block, /agoraConfigured: false/);
  assert.doesNotMatch(block, /agora_rtc/);
});
