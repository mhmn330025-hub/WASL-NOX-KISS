import assert from 'node:assert/strict';
import test from 'node:test';
import { ensureNoxWelcomeWallet, getNoxWallet, getNoxWalletTransactions } from '../server/integrations/supabaseWallet.js';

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

test('wallet adapter does not leak provider error bodies', async () => {
  const mock = mockFetch({ error: 'sensitive sql detail' }, 500);
  await assert.rejects(
    () => getNoxWallet('firebase-uid-2', env, { fetcher: mock.fetcher }),
    (error: unknown) => error instanceof Error && !error.message.includes('sensitive'),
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
