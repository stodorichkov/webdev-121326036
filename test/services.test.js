import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAuthService, hashPassword, verifyPassword } from '../src/services/auth.js';
import { createEventService } from '../src/services/events.js';
import { ServiceError } from '../src/services/errors.js';
import { createEventRepo } from '../src/data/events.js';
import { DEMO_PASSWORD } from '../src/data/seed.js';
import { count, makeServices, NOW, SECRET } from './helpers.js';

const rejects = (promise, kind, message) =>
  assert.rejects(promise, (err) => err instanceof ServiceError && err.kind === kind && (!message || err.message === message));

test('AC-1 sign-up stores a scrypt hash, never the password, and starts a session', async () => {
  const { auth, db } = await makeServices();
  const { user, session } = await auth.signUp({ email: ' New@Example.com ', name: 'New', password: 'longenough' });
  assert.equal(user.email, 'new@example.com');
  assert.ok(session.token.length > 20);
  const row = await db.one('SELECT password_hash FROM users WHERE id = $1', [user.id]);
  assert.match(row.password_hash, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.ok(!row.password_hash.includes('longenough'));
  assert.equal((await auth.userForToken(session.token)).id, user.id);
});

test('AC-1 sign-up refuses a bad e-mail, a missing name, a short password and a taken e-mail', async () => {
  const { auth } = await makeServices();
  await rejects(auth.signUp({ email: 'nope', name: 'X', password: 'longenough' }), 'invalid');
  await rejects(auth.signUp({ email: 'x@example.com', name: '  ', password: 'longenough' }), 'invalid');
  await rejects(auth.signUp({ email: 'x@example.com', name: 'X', password: 'short' }), 'invalid');
  await rejects(auth.signUp({ email: 'BOB@example.com', name: 'X', password: 'longenough' }), 'conflict');
  await rejects(auth.signUp({}), 'invalid');
  await rejects(auth.signUp({ email: 'x@example.com' }), 'invalid', 'Enter your name');
  await rejects(auth.signUp({ email: 'x@example.com', name: 'X' }), 'invalid', 'The password must be at least 8 characters');
});

test('AC-2 a wrong password or unknown e-mail gives "Wrong e-mail or password" and no session', async () => {
  const { auth, db } = await makeServices();
  const sessions = () => count(db, 'SELECT COUNT(*)::int AS n FROM sessions');
  const before = await sessions();
  await rejects(auth.signIn({ email: 'bob@example.com', password: 'wrong-password' }), 'unauthenticated', 'Wrong e-mail or password');
  await rejects(auth.signIn({ email: 'ghost@example.com', password: DEMO_PASSWORD }), 'unauthenticated', 'Wrong e-mail or password');
  await rejects(auth.signIn({}), 'unauthenticated');
  await rejects(auth.signIn({ email: 'bob@example.com' }), 'unauthenticated', 'Wrong e-mail or password');
  assert.equal(await sessions(), before);
});

test('AC-2 the right password signs in', async () => {
  const { auth } = await makeServices();
  const { user } = await auth.signIn({ email: 'Bob@Example.com', password: DEMO_PASSWORD });
  assert.equal(user.name, 'Bob Member');
});

test('AC-2 verifyPassword rejects a malformed or missing stored hash', () => {
  assert.equal(verifyPassword('x', null), false);
  assert.equal(verifyPassword('x', 'plain-text'), false);
  assert.equal(verifyPassword('x', 'scrypt$$'), false);
  assert.equal(verifyPassword('secret12', hashPassword('secret12')), true);
});

test('AC-3 an unknown, missing or expired session token gives no user', async () => {
  let now = NOW;
  const { auth } = await makeServices({ now: () => now });
  assert.equal(await auth.userForToken(null), null);
  assert.equal(await auth.userForToken('not-a-real-token'), null);
  const { session } = await auth.signIn({ email: 'bob@example.com', password: DEMO_PASSWORD });
  now = new Date(NOW.getTime() + 8 * 24 * 60 * 60 * 1000);
  assert.equal(await auth.userForToken(session.token), null);
  now = NOW;
  assert.equal(await auth.userForToken(session.token), null, 'the expired session was deleted');
});

test('AC-3 a session token is stored keyed with SESSION_SECRET, so another secret cannot use it', async () => {
  const { auth, users, db } = await makeServices();
  const { session } = await auth.signIn({ email: 'bob@example.com', password: DEMO_PASSWORD });
  const stored = await db.query('SELECT token_hash FROM sessions');
  assert.ok(stored.every((r) => r.token_hash !== session.token));
  const other = createAuthService({ users, sessionSecret: 'another-secret', now: () => NOW });
  assert.equal(await other.userForToken(session.token), null);
  assert.throws(() => createAuthService({ users }), /sessionSecret/);
});

test('AC-13 signing out deletes the session; signing out without a token is harmless', async () => {
  const { auth } = await makeServices();
  const { session } = await auth.signIn({ email: 'bob@example.com', password: DEMO_PASSWORD });
  await auth.signOut(session.token);
  assert.equal(await auth.userForToken(session.token), null);
  await auth.signOut(null);
});

test('AC-4 a member sees only upcoming events of their own clubs, sorted, with free places', async () => {
  const { auth, eventService } = await makeServices();
  const { user: bob } = await auth.signIn({ email: 'bob@example.com', password: DEMO_PASSWORD });
  const events = await eventService.listUpcoming(bob);
  assert.deepEqual(events.map((e) => e.title), ['Blitz tournament', 'Simultaneous exhibition']);
  assert.ok(events.every((e) => e.clubName === 'Chess Club'), 'no Hiking Club event: Bob is not a member');
  assert.ok(events.every((e) => e.startsAt > NOW.toISOString()), 'the past lecture is not listed');
  const [blitz, sim] = events;
  assert.equal(blitz.freePlaces, 15);
  assert.equal(blitz.registered, false);
  assert.equal(sim.freePlaces, 0);
  assert.equal(sim.registered, true);
});

test('AC-4 a member of two clubs sees events from both', async () => {
  const { auth, eventService } = await makeServices();
  const { user: alice } = await auth.signIn({ email: 'alice@example.com', password: DEMO_PASSWORD });
  const clubs = new Set((await eventService.listUpcoming(alice)).map((e) => e.clubName));
  assert.deepEqual([...clubs].sort(), ['Chess Club', 'Hiking Club']);
});

test('AC-3 listing events without a user is refused', async () => {
  const { eventService } = await makeServices();
  await rejects(eventService.listUpcoming(null), 'unauthenticated');
});

test('AC-4 a new user with no clubs sees an empty list', async () => {
  const { auth, eventService } = await makeServices();
  const { user } = await auth.signUp({ email: 'lonely@example.com', name: 'Lonely', password: 'longenough' });
  assert.deepEqual(await eventService.listUpcoming(user), []);
});

test('services use the real clock when none is passed', async () => {
  const { users, db } = await makeServices();
  const auth = createAuthService({ users, sessionSecret: SECRET });
  const { user, session } = await auth.signIn({ email: 'bob@example.com', password: DEMO_PASSWORD });
  assert.equal((await auth.userForToken(session.token)).id, user.id);
  assert.ok(Array.isArray(await createEventService({ events: createEventRepo(db) }).listUpcoming(user)));
});
