import assert from 'node:assert/strict';
import test from 'node:test';
import { SupabaseWalletHttpError, ensureNoxWelcomeWallet, getNoxWallet, getNoxWalletTransactions, getNoxPaymentSettings, setNoxPaymentSettings } from '../server/integrations/supabaseWallet.js';

const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'server-only-test-key',
};

function mockFetch(payload: unknown, status = 200) {
  let calledUrl = '';
  let calledInit: RequestInit | undefined;
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    calledUrl = String(input);
    calledInit = init;
    return new Response(JSON.stringify(payload), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  return { fetcher, get url() { return calledUrl; }, get init() { return calledInit; } };
}

test('welcome wallet calls the server-only Supabase RPC with the verified UID', async () => {
  const mock = mockFetch({ granted: true, status: 'granted', amountNxc: 100, balanceNxc: 100 });
  const result = await ensureNoxWelcomeWallet('firebase-uid-1', env, { fetcher: mock.fetcher });
  assert.equal(result.balanceNxc, 100);
  assert.equal(mock.url, 'https://example.supabase.co/rest/v1/rpc/nox_ensure_welcome_wallet');
  assert.equal((mock.init?.headers as Record<string, string>).apikey, env.SUPABASE_SERVICE_ROLE_KEY);
  assert.equal(mock.init?.method, 'POST');
});

test('welcome wallet rejects client-like invalid identity values', async () => {
  await assert.rejects(() => ensureNoxWelcomeWallet('', env, { fetcher: mockFetch({}).fetcher }));
});

test('wallet read returns null for an account without a wallet', async () => {
  const mock = mockFetch(null);
  assert.equal(await getNoxWallet('firebase-uid-2', env, { fetcher: mock.fetcher }), null);
});

test('wallet read validates integer balances', async () => {
  const mock = mockFetch({ balanceNxc: 1.5, totalEarnedNxc: 100, totalSpentNxc: 0, updatedAt: '2027-01-02T00:00:00Z' });
  await assert.rejects(() => getNoxWallet('firebase-uid-2', env, { fetcher: mock.fetcher }));
});

test('wallet adapter fails closed without server credentials', async () => {
  await assert.rejects(() => getNoxWallet('firebase-uid-2', {}, { fetcher: mockFetch(null).fetcher }));
});

test('wallet adapter rejects malformed provider JSON without exposing its body', async () => {
  const fetcher = (async () => new Response('{not-json', {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })) as typeof fetch;
  await assert.rejects(() => getNoxWallet('firebase-uid-2', env, { fetcher }), SyntaxError);
});

test('wallet adapter does not leak provider error bodies', async () => {
  const mock = mockFetch({ error: 'sensitive sql detail' }, 500);
  await assert.rejects(
    () => getNoxWallet('firebase-uid-2', env, { fetcher: mock.fetcher }),
    (error: unknown) => error instanceof Error && !error.message.includes('sensitive'),
  );
});

test('wallet adapter preserves provider status without exposing its response body', async () => {
  const mock = mockFetch({ error: 'sensitive constraint detail' }, 409);
  await assert.rejects(
    () => getNoxWallet('firebase-uid-2', env, { fetcher: mock.fetcher }),
    (error: unknown) => error instanceof SupabaseWalletHttpError &&
      error.status === 409 && !error.message.includes('sensitive'),
  );
});


test('wallet transaction history uses the verified UID and bounded limit', async () => {
  const mock = mockFetch([{
    id: 'tx-1', type: 'welcome_bonus', amountNxc: 100, direction: 'credit',
    referenceId: null, idempotencyKey: 'welcome_bonus:firebase-uid-1',
    note: 'welcome', createdAt: '2027-01-02T00:00:00Z',
  }]);
  const result = await getNoxWalletTransactions('firebase-uid-1', 25, env, { fetcher: mock.fetcher });
  assert.equal(result.length, 1);
  assert.equal(result[0].amountNxc, 100);
  assert.equal(mock.url, 'https://example.supabase.co/rest/v1/rpc/nox_get_wallet_transactions');
  assert.deepEqual(JSON.parse(String(mock.init?.body)), {
    p_firebase_uid: 'firebase-uid-1', p_limit: 25,
  });
});

test('wallet transaction history rejects unsafe limits and malformed ledger rows', async () => {
  await assert.rejects(() => getNoxWalletTransactions('firebase-uid-1', 101, env, {
    fetcher: mockFetch([]).fetcher,
  }));
  await assert.rejects(() => getNoxWalletTransactions('firebase-uid-1', 40, env, {
    fetcher: mockFetch([{ id: 'bad', type: 'gift_send', amountNxc: -1 }]).fetcher,
  }));
});


test('atomic gift adapter uses server RPC and sends only a fingerprint of request details', async () => {
  const mock = mockFetch({
    ok: true, duplicate: false, transactionId: 'tx-gift-1',
    giftId: 'gift_crown', amountNxc: 50, balanceNxc: 50,
  });
  const { sendNoxGift } = await import('../server/integrations/supabaseWallet.js');
  const result = await sendNoxGift('sender-uid', {
    recipientUid: 'recipient-uid',
    giftId: 'gift_crown',
    idempotencyKey: '12345678-1234-4234-8234-123456789012',
    contextLabel: 'live',
    liveSessionId: 'room-1',
  }, env, { fetcher: mock.fetcher });
  assert.equal(result.amountNxc, 50);
  assert.equal(mock.url, 'https://example.supabase.co/rest/v1/rpc/nox_send_gift');
  const body = JSON.parse(String(mock.init?.body));
  assert.equal(body.p_sender_uid, 'sender-uid');
  assert.equal(body.p_recipient_uid, 'recipient-uid');
  assert.equal(body.p_gift_id, 'gift_crown');
  assert.equal(body.p_idempotency_key, '12345678-1234-4234-8234-123456789012');
  assert.equal(typeof body.p_request_fingerprint, 'string');
  assert.equal(body.p_request_fingerprint.length, 64);
  assert.equal(JSON.stringify(body).includes('sender-uid:recipient-uid'), false);
});

test('atomic gift adapter rejects self-gifts and malformed idempotency keys', async () => {
  const { sendNoxGift } = await import('../server/integrations/supabaseWallet.js');
  await assert.rejects(() => sendNoxGift('same-uid', {
    recipientUid: 'same-uid', giftId: 'gift_bolt',
    idempotencyKey: '12345678-1234-4234-8234-123456789012', contextLabel: 'profile',
  }, env, { fetcher: mockFetch({}).fetcher }));
  await assert.rejects(() => sendNoxGift('sender-uid', {
    recipientUid: 'recipient-uid', giftId: 'gift_bolt',
    idempotencyKey: 'short', contextLabel: 'profile',
  }, env, { fetcher: mockFetch({}).fetcher }));
});

test('atomic gift adapter rejects malformed Supabase responses', async () => {
  const { sendNoxGift } = await import('../server/integrations/supabaseWallet.js');
  await assert.rejects(() => sendNoxGift('sender-uid', {
    recipientUid: 'recipient-uid', giftId: 'gift_bolt',
    idempotencyKey: '12345678-1234-4234-8234-123456789012', contextLabel: 'profile',
  }, env, { fetcher: mockFetch({ ok: true, duplicate: false, transactionId: 'x', giftId: 'gift_bolt', amountNxc: -5, balanceNxc: 10 }).fetcher }));
});


test('gift catalog adapter validates server-owned prices and metadata', async () => {
  const { getNoxGiftCatalog } = await import('../server/integrations/supabaseWallet.js');
  const mock = mockFetch([{
    id: 'gift_bolt', name: 'شرارة البرق', priceNxc: 10, xpValue: 15,
    iconKey: 'zap', effectStyle: 'gold_spark', active: true,
    updatedAt: '2027-01-02T00:00:00Z',
  }]);
  const result = await getNoxGiftCatalog(env, { fetcher: mock.fetcher });
  assert.equal(result.length, 1);
  assert.equal(result[0].name, 'شرارة البرق');
  assert.equal(result[0].priceNxc, 10);
  assert.equal(mock.url, 'https://example.supabase.co/rest/v1/rpc/nox_get_gift_catalog');
});

test('gift catalog adapter rejects malformed prices', async () => {
  const { getNoxGiftCatalog } = await import('../server/integrations/supabaseWallet.js');
  await assert.rejects(() => getNoxGiftCatalog(env, {
    fetcher: mockFetch([{ id: 'gift_bolt', name: 'شرارة البرق', priceNxc: -1, xpValue: 15, iconKey: 'zap', effectStyle: 'gold_spark', active: true, updatedAt: 'now' }]).fetcher,
  }));
});


test('recharge package catalogue validates server-owned NXC package values', async () => {
  const { getNoxRechargePackages } = await import('../server/integrations/supabaseWallet.js');
  const mock=mockFetch([{
    id:'pkg_usd_1',title:'باقة البداية',priceUsd:1,baseNxc:2000,
    bonusPercent:0,bonusNxc:0,totalNxc:2000,
  }]);
  const rows=await getNoxRechargePackages(env,{fetcher:mock.fetcher});
  assert.equal(rows[0].totalNxc,2000);
  assert.equal(mock.url,'https://example.supabase.co/rest/v1/rpc/nox_get_recharge_packages');
});

test('recharge request adapter sends server-authoritative package id and idempotency fingerprint', async () => {
  const { createNoxRechargeRequest } = await import('../server/integrations/supabaseWallet.js');
  const mock=mockFetch({ok:true,duplicate:false,request:{id:'request-1',status:'pending'}});
  const result=await createNoxRechargeRequest('firebase-uid-1',{
    packageId:'pkg_usd_15',currencyCode:'EGP',localAmount:750,
    senderPhone:'01000000000',transferReference:'OC-123456',
    idempotencyKey:'12345678-1234-4234-8234-123456789012',
  },env,{fetcher:mock.fetcher});
  assert.equal(result.request.id,'request-1');
  assert.equal(mock.url,'https://example.supabase.co/rest/v1/rpc/nox_create_recharge_request');
  const body=JSON.parse(String(mock.init?.body));
  assert.equal(body.p_firebase_uid,'firebase-uid-1');
  assert.equal(body.p_package_id,'pkg_usd_15');
  assert.equal(body.p_currency_code,'EGP');
  assert.equal(body.p_local_amount,750);
  assert.equal(body.p_request_hash.length,64);
});

test('recharge request adapter rejects invalid amounts and transfer references', async () => {
  const { createNoxRechargeRequest } = await import('../server/integrations/supabaseWallet.js');
  await assert.rejects(()=>createNoxRechargeRequest('firebase-uid-1',{
    packageId:'pkg_usd_1',currencyCode:'EGP',localAmount:-1,
    senderPhone:'01000000000',transferReference:'OC-123456',
    idempotencyKey:'12345678-1234-4234-8234-123456789012',
  },env,{fetcher:mockFetch({}).fetcher}));
});


test('recharge review adapter accepts idempotent approved retries with original credit details', async () => {
  const { reviewNoxRechargeRequest } = await import('../server/integrations/supabaseWallet.js');
  const requestId='123e4567-e89b-42d3-a456-426614174000';
  const mock=mockFetch({
    ok:true,duplicate:true,status:'approved',requestId,
    creditedNxc:88000,firstRechargeBonusNxc:40000,
  });
  const result=await reviewNoxRechargeRequest(
    requestId,'approve','admin-firebase-uid',undefined,env,{fetcher:mock.fetcher}
  );
  assert.equal(result.duplicate,true);
  assert.equal(result.creditedNxc,88000);
  assert.equal(result.firstRechargeBonusNxc,40000);
});

test('recharge review adapter accepts rejected retries without fabricated credit fields', async () => {
  const { reviewNoxRechargeRequest } = await import('../server/integrations/supabaseWallet.js');
  const requestId='123e4567-e89b-42d3-a456-426614174000';
  const mock=mockFetch({ok:true,duplicate:true,status:'rejected',requestId});
  const result=await reviewNoxRechargeRequest(
    requestId,'reject','admin-firebase-uid',undefined,env,{fetcher:mock.fetcher}
  );
  assert.equal(result.duplicate,true);
  assert.equal(result.status,'rejected');
  assert.equal(result.creditedNxc,undefined);
  assert.equal(result.firstRechargeBonusNxc,undefined);
});

test('recharge review adapter calls the privileged atomic review RPC', async () => {
  const { reviewNoxRechargeRequest } = await import('../server/integrations/supabaseWallet.js');
  const mock=mockFetch({ok:true,duplicate:false,status:'approved',requestId:'123e4567-e89b-42d3-a456-426614174000',creditedNxc:63000,firstRechargeBonusNxc:30000});
  const result=await reviewNoxRechargeRequest(
    '123e4567-e89b-42d3-a456-426614174000','approve','admin-firebase-uid',undefined,env,{fetcher:mock.fetcher}
  );
  assert.equal(result.creditedNxc,63000);
  assert.equal(result.firstRechargeBonusNxc,30000);
  assert.equal(mock.url,'https://example.supabase.co/rest/v1/rpc/nox_review_recharge_request');
});


test('payment settings are read from the Supabase RPC and validated', async () => {
  const mock = mockFetch({
    method: 'vodafone_cash',
    destinationNumber: '01012345678',
    instructions: 'حوّل ثم أرسل المرجع',
    updatedAt: '2027-01-02T00:00:00Z',
  });
  const settings = await getNoxPaymentSettings(env, { fetcher: mock.fetcher });
  assert.equal(settings.destinationNumber, '01012345678');
  assert.equal(mock.url, 'https://example.supabase.co/rest/v1/rpc/nox_get_payment_settings');
});

test('payment settings can be disabled with an empty destination number', async () => {
  const mock = mockFetch({
    method: 'vodafone_cash',
    destinationNumber: '',
    instructions: 'الشحن متوقف مؤقتاً',
    updatedAt: '2027-01-02T00:00:00Z',
  });
  const settings = await setNoxPaymentSettings('admin-uid', '', 'الشحن متوقف مؤقتاً', env, { fetcher: mock.fetcher });
  assert.equal(settings.destinationNumber, '');
  assert.match(String(mock.init?.body), /"p_destination_number":""/);
});

test('payment settings reject invalid destination numbers before calling Supabase', async () => {
  await assert.rejects(() => setNoxPaymentSettings('admin-uid', 'bad-number!', undefined, env, { fetcher: mockFetch({}).fetcher }));
});
