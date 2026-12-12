import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_PASSWORD } from '../src/data/seed.js';
import { NOW, makeServices, startApp } from './helpers.js';

const MINUTE = 60 * 1000;
const ALICE = 'alice@example.com';

/** a server behind a proxy (as on Render) with a clock the test moves */
async function behindProxy() {
  const clock = { t: NOW.getTime() };
  const app = await startApp({ now: () => new Date(clock.t), appOptions: { trustProxy: true } });
  const from = (ip) => {
    const call = app.client();
    return (method, path, body) => call(method, path, body, { 'X-Forwarded-For': ip });
  };
  return { app, clock, from };
}

test('R3: after 10 failed sign-ins from one address the 11th is 429, even with the right password; other addresses still get in', async () => {
  const { app, from } = await behindProxy();
  try {
    const attacker = from('203.0.113.7');
    for (let i = 0; i < 10; i++) {
      assert.equal((await attacker('POST', '/api/auth/signin', { email: ALICE, password: `guess-${i}` })).status, 401);
    }
    const blocked = await attacker('POST', '/api/auth/signin', { email: ALICE, password: DEMO_PASSWORD });
    assert.equal(blocked.status, 429);
    assert.match(blocked.body.error, /Too many attempts/);
    assert.equal(blocked.cookie, '', 'no session for a blocked attempt');
    // the limit is per address, so the attacker cannot lock Alice out of her own account
    assert.equal((await from('198.51.100.20')('POST', '/api/auth/signin', { email: ALICE, password: DEMO_PASSWORD })).status, 200);
  } finally {
    await app.close();
  }
});

test('R3: successful sign-ins do not count, and the address may try again after 15 minutes', async () => {
  const { app, clock, from } = await behindProxy();
  try {
    const user = from('203.0.113.8');
    for (let i = 0; i < 12; i++) {
      assert.equal((await user('POST', '/api/auth/signin', { email: ALICE, password: DEMO_PASSWORD })).status, 200);
    }
    for (let i = 0; i < 10; i++) await user('POST', '/api/auth/signin', { email: ALICE, password: 'wrong-pass' });
    assert.equal((await user('POST', '/api/auth/signin', { email: ALICE, password: DEMO_PASSWORD })).status, 429);
    clock.t += 14 * MINUTE;
    assert.equal((await user('POST', '/api/auth/signin', { email: ALICE, password: DEMO_PASSWORD })).status, 429);
    clock.t += 1 * MINUTE;
    assert.equal((await user('POST', '/api/auth/signin', { email: ALICE, password: DEMO_PASSWORD })).status, 200);
  } finally {
    await app.close();
  }
});

test('R3: one address can create at most 10 accounts per 15 minutes', async () => {
  const { app, from } = await behindProxy();
  try {
    const bot = from('203.0.113.9');
    for (let i = 0; i < 10; i++) {
      const res = await bot('POST', '/api/auth/signup', { email: `bot${i}@example.com`, name: 'Bot', password: 'password-1' });
      assert.equal(res.status, 201);
    }
    const blocked = await bot('POST', '/api/auth/signup', { email: 'bot10@example.com', name: 'Bot', password: 'password-1' });
    assert.equal(blocked.status, 429);
    assert.match(blocked.body.error, /Too many attempts/);
    assert.equal((await from('198.51.100.21')('POST', '/api/auth/signup', { email: 'human@example.com', name: 'Human', password: 'password-1' })).status, 201);
  } finally {
    await app.close();
  }
});

test('R3: without a trusted proxy a forged X-Forwarded-For does not reset the count', async () => {
  const app = await startApp();
  try {
    const call = app.client();
    for (let i = 0; i < 10; i++) {
      await call('POST', '/api/auth/signin', { email: ALICE, password: 'wrong-pass' }, { 'X-Forwarded-For': `10.0.0.${i}` });
    }
    const res = await call('POST', '/api/auth/signin', { email: ALICE, password: DEMO_PASSWORD }, { 'X-Forwarded-For': '10.0.0.99' });
    assert.equal(res.status, 429);
  } finally {
    await app.close();
  }
});

test('R3: the limit lives in the auth service, so it holds for any caller that names its client', async () => {
  let t = NOW.getTime();
  const { auth } = await makeServices({ now: () => new Date(t) });
  const wrong = () => auth.signIn({ email: ALICE, password: 'wrong-pass' }, { client: 'a' });
  for (let i = 0; i < 10; i++) await assert.rejects(wrong(), { kind: 'unauthenticated' });
  await assert.rejects(auth.signIn({ email: ALICE, password: DEMO_PASSWORD }, { client: 'a' }), { kind: 'rate_limited' });
  await auth.signIn({ email: ALICE, password: DEMO_PASSWORD }, { client: 'b' });
  // an old address's entry is forgotten once its window has passed
  t += 15 * MINUTE;
  await assert.rejects(auth.signIn({ email: ALICE, password: 'wrong-pass' }, { client: 'c' }), { kind: 'unauthenticated' });
  await auth.signIn({ email: ALICE, password: DEMO_PASSWORD }, { client: 'a' });
});

test('R3: behind Render the limit follows CF-Connecting-IP, which Cloudflare sets, not the proxy address that changes per request', async () => {
  // On Render the last X-Forwarded-For entry is one of several proxies and changes from request to
  // request, so counting by it never reaches the limit (seen on the live site after the first fix).
  const app = await startApp({ appOptions: { trustProxy: true } });
  try {
    const call = app.client();
    const via = (i, client = '203.0.113.50') => ({ 'CF-Connecting-IP': client, 'X-Forwarded-For': `${client}, 10.201.${i}.7` });
    for (let i = 0; i < 10; i++) {
      assert.equal((await call('POST', '/api/auth/signin', { email: ALICE, password: 'wrong-pass' }, via(i))).status, 401);
    }
    assert.equal((await call('POST', '/api/auth/signin', { email: ALICE, password: DEMO_PASSWORD }, via(10))).status, 429);
    assert.equal((await call('POST', '/api/auth/signin', { email: ALICE, password: DEMO_PASSWORD }, via(11, '198.51.100.60'))).status, 200);
  } finally {
    await app.close();
  }
});
