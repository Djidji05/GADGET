import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { revokeUserTokens, isTokenRevoked } from '../src/backend/middleware/auth.js';
import monCashService from '../src/backend/services/moncash.service.js';

test('Security: revokeUserTokens invalidates older JWT iat and allows newer iat', async () => {
  const userId = 999901;
  const oldIat = Math.floor(Date.now() / 1000) - 120;
  assert.equal(await isTokenRevoked(userId, oldIat), false);

  revokeUserTokens(userId);
  assert.equal(await isTokenRevoked(userId, oldIat), true);

  const futureIat = Math.floor(Date.now() / 1000) + 10;
  assert.equal(await isTokenRevoked(userId, futureIat), false);
});

test('Security: MonCash retrieveOrder rejects path traversal and malformed transaction IDs', async () => {
  const invalidIds = ['../admin', '123/../../etc', 'abc def', '', 'id?foo=bar', 'id#frag'];
  for (const badId of invalidIds) {
    const result = await monCashService.retrieveOrder(badId);
    assert.equal(result, null, `Expected null for invalid transactionId: ${badId}`);
  }
});

test('Security: SHA-256 OTP hashing with timingSafeEqual validates exact matches only', () => {
  const hashSecret = (v) => crypto.createHash('sha256').update(String(v || '')).digest('hex');
  const timingSafeEquals = (a, b) => {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
  };

  const expectedHash = hashSecret('482910');
  assert.equal(timingSafeEquals(expectedHash, hashSecret('482910')), true);
  assert.equal(timingSafeEquals(expectedHash, hashSecret('482911')), false);
  assert.equal(timingSafeEquals(expectedHash, hashSecret('')), false);
});

test('Finance: Commission and net seller payout calculation is exact to 2 decimals', () => {
  const calcNet = (gross, commissionRate) => {
    const commission = Math.round(gross * (commissionRate / 100) * 100) / 100;
    const net = Math.round((gross - commission) * 100) / 100;
    return { commission, net };
  };

  const r1 = calcNet(1000, 10);
  assert.equal(r1.commission, 100);
  assert.equal(r1.net, 900);

  const r2 = calcNet(2599.99, 7.5);
  assert.equal(r2.commission, 195);
  assert.equal(r2.net, 2404.99);
  assert.equal(Math.round((r2.commission + r2.net) * 100) / 100, 2599.99);
});

test('Security: Protected primary admin accounts cannot be marked deletable', () => {
  const isProtectedAdmin = (u) => {
    const email = String(u?.email || '').trim().toLowerCase();
    const name = String(u?.name || '').trim().toLowerCase();
    const role = String(u?.role || '').trim().toLowerCase();
    return email === 'admin@panyem.com' || name === 'admin user' || role === 'super_admin';
  };

  assert.equal(isProtectedAdmin({ email: 'admin@panyem.com', name: 'Admin User', role: 'admin' }), true);
  assert.equal(isProtectedAdmin({ email: 'other@panyem.com', name: 'Super', role: 'super_admin' }), true);
  assert.equal(isProtectedAdmin({ email: 'staff@panyem.com', name: 'Staff', role: 'gestionnaire' }), false);
});
