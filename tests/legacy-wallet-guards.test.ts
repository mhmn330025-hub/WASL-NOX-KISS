import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

test('legacy in-memory wallet mutation endpoints are fail-closed', async () => {
  const source = await readFile(join(process.cwd(), 'server.ts'), 'utf8');
  const guardStart = source.indexOf("Fail closed: legacy in-memory wallet mutations");
  const legacyRoutesStart = source.indexOf("app.post('/api/v1/wallet/unlock-video'");

  assert.notEqual(guardStart, -1, 'legacy wallet guard must exist');
  assert.notEqual(legacyRoutesStart, -1, 'legacy route definitions must remain identifiable');
  assert.ok(guardStart < legacyRoutesStart, 'guard must be registered before legacy routes');

  for (const route of [
    '/api/v1/wallet/unlock-video',
    '/api/v1/wallet/purchase-frame',
    '/api/v1/wallet/upgrade-vip',
    '/api/v1/wallet/payout',
    '/api/v1/wallet/gift',
  ]) {
    assert.ok(source.includes(`'${route}'`), `guard must cover ${route}`);
  }

  assert.match(source.slice(guardStart, legacyRoutesStart), /res\.status\(410\)/);
});
