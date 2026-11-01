import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_PASSWORD } from '../src/data/seed.js';
import { startApp } from './helpers.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.close());

test('AC-3 GET /api/events without a session cookie is 401 with no event data', async () => {
  const res = await app.client()('GET', '/api/events');
  assert.equal(res.status, 401);
  assert.equal(res.body.events, undefined);
  const forged = await app.client()('GET', '/api/events', undefined, { cookie: 'sid=forged' });
  assert.equal(forged.status, 401);
});

test('AC-1 sign-up over HTTP sets an HttpOnly session cookie and the events list opens', async () => {
  const call = app.client();
  const res = await call('POST', '/api/auth/signup', { email: 'carol@example.com', name: 'Carol', password: 'carolpass1' });
  assert.equal(res.status, 201);
  assert.match(res.headers.get('set-cookie'), /HttpOnly/);
  assert.match(res.headers.get('set-cookie'), /SameSite=Lax/);
  assert.equal((await call('GET', '/api/events')).status, 200);
  assert.equal((await call('GET', '/api/me')).body.user.email, 'carol@example.com');
  const again = await app.client()('POST', '/api/auth/signup', { email: 'carol@example.com', name: 'C', password: 'carolpass1' });
  assert.equal(again.status, 409);
});

test('AC-2 a wrong password is 401 "Wrong e-mail or password" and sets no cookie', async () => {
  const res = await app.client()('POST', '/api/auth/signin', { email: 'bob@example.com', password: 'wrong-pass' });
  assert.equal(res.status, 401);
  assert.equal(res.body.error, 'Wrong e-mail or password');
  assert.equal(res.headers.get('set-cookie'), null);
});

test('AC-4 a signed-in member gets their upcoming events with free places', async () => {
  const call = app.client();
  assert.equal((await call('POST', '/api/auth/signin', { email: 'bob@example.com', password: DEMO_PASSWORD })).status, 200);
  const res = await call('GET', '/api/events');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.events.map((e) => [e.title, e.freePlaces]), [['Blitz tournament', 15], ['Simultaneous exhibition', 0]]);
});

test('AC-13 after sign-out the old cookie gets 401', async () => {
  const call = app.client();
  const signin = await call('POST', '/api/auth/signin', { email: 'bob@example.com', password: DEMO_PASSWORD });
  const old = signin.cookie;
  const out = await call('POST', '/api/auth/signout');
  assert.equal(out.status, 204);
  assert.match(out.headers.get('set-cookie'), /Max-Age=0/);
  const res = await app.client()('GET', '/api/events', undefined, { cookie: old });
  assert.equal(res.status, 401);
  assert.equal((await app.client()('GET', '/api/me')).status, 401);
});

test('bad JSON is 400, unknown routes are 404, the UI and health check are served', async () => {
  const call = app.client();
  assert.equal((await call('POST', '/api/auth/signin', '{not json')).status, 400);
  assert.equal((await call('POST', '/api/auth/signin', 'x'.repeat(100_001))).status, 400);
  assert.equal((await call('GET', '/api/nope')).status, 404);
  assert.equal((await call('GET', '/missing.html')).status, 404);
  assert.equal((await call('GET', '/../package.json')).status, 404);
  const page = await call('GET', '/');
  assert.equal(page.status, 200);
  assert.match(page.body, /<title>ClubSeats<\/title>/);
  assert.equal((await call('GET', '/api/health')).body.ok, true);
});
