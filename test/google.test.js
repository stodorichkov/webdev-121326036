import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ServiceError } from '../src/services/errors.js';
import { createGoogleClient, googleFromEnv } from '../src/providers/google.js';
import { DEMO_PASSWORD } from '../src/data/seed.js';
import { count, makeServices, startApp } from './helpers.js';

// A fake Google: tests never call the real provider.
const fakeGoogle = (profile) => ({
  authUrl: (state) => `https://accounts.example/auth?state=${state}`,
  profile: async () => {
    if (profile instanceof Error) throw profile;
    return profile;
  },
});
const BOB_GOOGLE = { subject: 'g-bob', email: 'Bob@Example.com', emailVerified: true, name: 'Bob G' };

const rejects = (promise, kind, message) =>
  assert.rejects(promise, (err) => err instanceof ServiceError && err.kind === kind && (!message || err.message === message));

test('AC-11 a verified Google e-mail that matches a local account signs in to that same account', async () => {
  const { auth, db } = await makeServices({ google: fakeGoogle(BOB_GOOGLE) });
  const local = (await auth.signIn({ email: 'bob@example.com', password: DEMO_PASSWORD })).user;
  const { user, session } = await auth.signInWithGoogle('code-1');
  assert.equal(user.id, local.id);
  assert.equal((await auth.userForToken(session.token)).id, local.id);
  assert.equal(await count(db, "SELECT COUNT(*)::int AS n FROM users WHERE email = 'bob@example.com'"), 1);
  assert.equal(await count(db, "SELECT COUNT(*)::int AS n FROM identities WHERE provider = 'google' AND user_id = $1", [local.id]), 1);
  const again = await auth.signInWithGoogle('code-2');
  assert.equal(again.user.id, local.id, 'the second time the linked identity is used');
  assert.equal(await count(db, 'SELECT COUNT(*)::int AS n FROM identities'), 1);
});

test('AC-11 an unverified Google e-mail is never linked, and the user is told to sign in with the password first', async () => {
  const { auth, db } = await makeServices({ google: fakeGoogle({ ...BOB_GOOGLE, emailVerified: false }) });
  await rejects(auth.signInWithGoogle('code'), 'forbidden', 'Google has not verified this e-mail address. Sign in with your password first.');
  assert.equal(await count(db, 'SELECT COUNT(*)::int AS n FROM identities'), 0);
});

test('AC-11 a verified new e-mail creates one account with no password', async () => {
  const { auth, db } = await makeServices({ google: fakeGoogle({ subject: 'g-new', email: 'new@example.com', emailVerified: true }) });
  const { user } = await auth.signInWithGoogle('code');
  assert.deepEqual({ ...user }, { id: user.id, email: 'new@example.com', name: 'new@example.com' });
  assert.equal((await db.one('SELECT password_hash FROM users WHERE id = $1', [user.id])).password_hash, null);
  await assert.rejects(auth.signIn({ email: 'new@example.com', password: 'anything12' }), /Wrong e-mail or password/);
});

test('AC-11 a failing provider, a broken profile, no code or no Google set-up are refused with a readable message', async () => {
  await rejects((await makeServices({ google: fakeGoogle(new Error('down')) })).auth.signInWithGoogle('c'), 'unauthenticated', 'Google sign-in failed. Try again.');
  await rejects((await makeServices({ google: fakeGoogle({ subject: '', email: 'x@example.com' }) })).auth.signInWithGoogle('c'), 'unauthenticated');
  await rejects((await makeServices({ google: fakeGoogle({ subject: 's', email: 'nope' }) })).auth.signInWithGoogle('c'), 'unauthenticated');
  await rejects((await makeServices({ google: fakeGoogle(null) })).auth.signInWithGoogle('c'), 'unauthenticated');
  await rejects((await makeServices({ google: fakeGoogle(BOB_GOOGLE) })).auth.signInWithGoogle(''), 'invalid');
  const { auth } = await makeServices();
  await rejects(auth.signInWithGoogle('c'), 'not_found', 'Sign in with Google is not set up on this server');
  assert.throws(() => auth.googleSignInUrl('s'), (err) => err.kind === 'not_found');
  assert.equal((await makeServices({ google: fakeGoogle(BOB_GOOGLE) })).auth.googleSignInUrl('abc'), 'https://accounts.example/auth?state=abc');
});

test('AC-11 over HTTP: start → Google → callback with the same state signs in to the existing account', async () => {
  const app = await startApp({ google: fakeGoogle(BOB_GOOGLE) });
  try {
    const call = app.client();
    const start = await call('GET', '/api/auth/google');
    assert.equal(start.status, 302);
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    assert.match(start.headers.get('set-cookie'), /^oauth_state=.+HttpOnly/);
    const back = await call('GET', `/api/auth/google/callback?code=abc&state=${state}`);
    assert.equal(back.status, 302);
    assert.equal(back.headers.get('location'), '/');
    const me = await call('GET', '/api/me');
    assert.equal(me.body.user.email, 'bob@example.com');

    const forged = await app.client()('GET', '/api/auth/google/callback?code=abc&state=forged', undefined, { cookie: `oauth_state=${state}` });
    assert.equal(forged.status, 302);
    assert.match(forged.headers.get('location'), /auth_error=The%20Google%20sign-in%20expired/);
    assert.equal(await count(app.db, 'SELECT COUNT(*)::int AS n FROM users WHERE email = $1', ['bob@example.com']), 1);
  } finally {
    await app.close();
  }
});

test('AC-11 over HTTP: an unverified e-mail comes back to the sign-in page with the message, and no Google set-up is 404', async () => {
  const app = await startApp({ google: fakeGoogle({ ...BOB_GOOGLE, emailVerified: false }) });
  try {
    const call = app.client();
    const start = await call('GET', '/api/auth/google');
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    const back = await call('GET', `/api/auth/google/callback?code=abc&state=${state}`);
    assert.match(decodeURIComponent(back.headers.get('location')), /auth_error=Google has not verified/);
    assert.equal((await call('GET', '/api/me')).status, 401);
  } finally {
    await app.close();
  }
  const plain = await startApp();
  try {
    assert.equal((await plain.client()('GET', '/api/auth/google')).status, 404);
  } finally {
    await plain.close();
  }
});

test('AC-11 the sign-in page can ask whether Google sign-in is set up, so it offers the button only then', async () => {
  const withGoogle = await startApp({ google: fakeGoogle(BOB_GOOGLE) });
  try {
    const res = await withGoogle.client()('GET', '/api/auth/options');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { google: true });
  } finally {
    await withGoogle.close();
  }
  const plain = await startApp();
  try {
    assert.deepEqual((await plain.client()('GET', '/api/auth/options')).body, { google: false });
  } finally {
    await plain.close();
  }
});

test('AC-11 an unexpected error in the callback is a generic 500', async () => {
  const app = await startApp({ google: fakeGoogle(BOB_GOOGLE) });
  try {
    app.auth.signInWithGoogle = async () => { throw new Error('boom'); };
    const call = app.client();
    const start = await call('GET', '/api/auth/google');
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    const res = await call('GET', `/api/auth/google/callback?code=x&state=${state}`);
    assert.equal(res.status, 500);
  } finally {
    await app.close();
  }
});

test('AC-11 the Google client builds the consent URL and reads the profile; a failed exchange throws', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('token')) return { ok: true, json: async () => ({ access_token: 'at' }) };
    return { ok: true, json: async () => ({ sub: '42', email: 'a@b.cd', email_verified: true, name: 'A' }) };
  };
  const client = createGoogleClient({ clientId: 'id', clientSecret: 'secret', redirectUri: 'https://x/cb', fetch });
  const url = new URL(client.authUrl('st'));
  assert.equal(url.searchParams.get('state'), 'st');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://x/cb');
  assert.deepEqual(await client.profile('code'), { subject: '42', email: 'a@b.cd', emailVerified: true, name: 'A' });
  assert.equal(calls[1].init.headers.Authorization, 'Bearer at');

  const badToken = createGoogleClient({ clientId: 'i', clientSecret: 's', redirectUri: 'r', fetch: async () => ({ ok: false, status: 400 }) });
  await assert.rejects(badToken.profile('c'), /token endpoint answered 400/);
  let n = 0;
  const badInfo = createGoogleClient({ clientId: 'i', clientSecret: 's', redirectUri: 'r', fetch: async () => (n++ ? { ok: false, status: 401 } : { ok: true, json: async () => ({}) }) });
  await assert.rejects(badInfo.profile('c'), /userinfo answered 401/);

  assert.equal(googleFromEnv({}), null);
  assert.equal(typeof googleFromEnv({ GOOGLE_CLIENT_ID: 'i', GOOGLE_CLIENT_SECRET: 's' }).authUrl, 'function');
  assert.match(googleFromEnv({ GOOGLE_CLIENT_ID: 'i', GOOGLE_CLIENT_SECRET: 's', PUBLIC_BASE_URL: 'https://app.example/' }).authUrl('s'), /redirect_uri=https%3A%2F%2Fapp\.example%2Fapi%2Fauth%2Fgoogle%2Fcallback/);
});
