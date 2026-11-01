import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../src/services/auth.js';
import { ServiceError } from '../src/services/errors.js';
import { DEMO_PASSWORD } from '../src/data/seed.js';
import { makeServices, NOW } from './helpers.js';

const rejects = (fn, kind, message) =>
  assert.throws(fn, (err) => err instanceof ServiceError && err.kind === kind && (!message || err.message === message));

test('AC-1 sign-up stores a scrypt hash, never the password, and starts a session', () => {
  const { auth, db } = makeServices();
  const { user, session } = auth.signUp({ email: ' New@Example.com ', name: 'New', password: 'longenough' });
  assert.equal(user.email, 'new@example.com');
  assert.ok(session.token.length > 20);
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
  assert.match(row.password_hash, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.ok(!row.password_hash.includes('longenough'));
  assert.equal(auth.userForToken(session.token).id, user.id);
});

test('AC-1 sign-up refuses a bad e-mail, a missing name, a short password and a taken e-mail', () => {
  const { auth } = makeServices();
  rejects(() => auth.signUp({ email: 'nope', name: 'X', password: 'longenough' }), 'invalid');
  rejects(() => auth.signUp({ email: 'x@example.com', name: '  ', password: 'longenough' }), 'invalid');
  rejects(() => auth.signUp({ email: 'x@example.com', name: 'X', password: 'short' }), 'invalid');
  rejects(() => auth.signUp({ email: 'BOB@example.com', name: 'X', password: 'longenough' }), 'conflict');
  rejects(() => auth.signUp({}), 'invalid');
  rejects(() => auth.signUp({ email: 'x@example.com' }), 'invalid', 'Enter your name');
  rejects(() => auth.signUp({ email: 'x@example.com', name: 'X' }), 'invalid', 'The password must be at least 8 characters');
});

test('AC-2 a wrong password or unknown e-mail gives "Wrong e-mail or password" and no session', () => {
  const { auth, db } = makeServices();
  const before = db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n;
  rejects(() => auth.signIn({ email: 'bob@example.com', password: 'wrong-password' }), 'unauthenticated', 'Wrong e-mail or password');
  rejects(() => auth.signIn({ email: 'ghost@example.com', password: DEMO_PASSWORD }), 'unauthenticated', 'Wrong e-mail or password');
  rejects(() => auth.signIn({}), 'unauthenticated');
  rejects(() => auth.signIn({ email: 'bob@example.com' }), 'unauthenticated', 'Wrong e-mail or password');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, before);
});

test('AC-2 the right password signs in', () => {
  const { auth } = makeServices();
  const { user } = auth.signIn({ email: 'Bob@Example.com', password: DEMO_PASSWORD });
  assert.equal(user.name, 'Bob Member');
});

test('AC-2 verifyPassword rejects a malformed or missing stored hash', () => {
  assert.equal(verifyPassword('x', null), false);
  assert.equal(verifyPassword('x', 'plain-text'), false);
  assert.equal(verifyPassword('x', 'scrypt$$'), false);
  assert.equal(verifyPassword('secret12', hashPassword('secret12')), true);
});

test('AC-3 an unknown, missing or expired session token gives no user', () => {
  let now = NOW;
  const { auth, users } = makeServices({ now: () => now });
  assert.equal(auth.userForToken(null), null);
  assert.equal(auth.userForToken('not-a-real-token'), null);
  const { session } = auth.signIn({ email: 'bob@example.com', password: DEMO_PASSWORD });
  now = new Date(NOW.getTime() + 8 * 24 * 60 * 60 * 1000);
  assert.equal(auth.userForToken(session.token), null);
  now = NOW;
  assert.equal(auth.userForToken(session.token), null, 'the expired session was deleted');
  assert.ok(users);
});

test('AC-13 signing out deletes the session; signing out without a token is harmless', () => {
  const { auth } = makeServices();
  const { session } = auth.signIn({ email: 'bob@example.com', password: DEMO_PASSWORD });
  auth.signOut(session.token);
  assert.equal(auth.userForToken(session.token), null);
  auth.signOut(null);
});

test('AC-4 a member sees only upcoming events of their own clubs, sorted, with free places', () => {
  const { auth, eventService } = makeServices();
  const { user: bob } = auth.signIn({ email: 'bob@example.com', password: DEMO_PASSWORD });
  const events = eventService.listUpcoming(bob);
  assert.deepEqual(events.map((e) => e.title), ['Blitz tournament', 'Simultaneous exhibition']);
  assert.ok(events.every((e) => e.clubName === 'Chess Club'), 'no Hiking Club event: Bob is not a member');
  assert.ok(events.every((e) => e.startsAt > NOW.toISOString()), 'the past lecture is not listed');
  const [blitz, sim] = events;
  assert.equal(blitz.freePlaces, 15);
  assert.equal(blitz.registered, false);
  assert.equal(sim.freePlaces, 0);
  assert.equal(sim.registered, true);
});

test('AC-4 a member of two clubs sees events from both', () => {
  const { auth, eventService } = makeServices();
  const { user: alice } = auth.signIn({ email: 'alice@example.com', password: DEMO_PASSWORD });
  const clubs = new Set(eventService.listUpcoming(alice).map((e) => e.clubName));
  assert.deepEqual([...clubs].sort(), ['Chess Club', 'Hiking Club']);
});

test('AC-3 listing events without a user is refused', () => {
  const { eventService } = makeServices();
  rejects(() => eventService.listUpcoming(null), 'unauthenticated');
});

test('AC-4 a new user with no clubs sees an empty list', () => {
  const { auth, eventService } = makeServices();
  const { user } = auth.signUp({ email: 'lonely@example.com', name: 'Lonely', password: 'longenough' });
  assert.deepEqual(eventService.listUpcoming(user), []);
});

test('services use the real clock when none is passed', async () => {
  const { createAuthService } = await import('../src/services/auth.js');
  const { createEventService } = await import('../src/services/events.js');
  const { users, db } = makeServices();
  const { createEventRepo } = await import('../src/data/events.js');
  const auth = createAuthService({ users });
  const { user, session } = auth.signIn({ email: 'bob@example.com', password: DEMO_PASSWORD });
  assert.equal(auth.userForToken(session.token).id, user.id);
  assert.ok(Array.isArray(createEventService({ events: createEventRepo(db) }).listUpcoming(user)));
});
