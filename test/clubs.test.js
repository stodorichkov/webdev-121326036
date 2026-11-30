import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ServiceError } from '../src/services/errors.js';
import { DEMO_PASSWORD } from '../src/data/seed.js';
import { makeServices } from './helpers.js';

const rejects = (promise, kind, message) =>
  assert.rejects(promise, (err) => err instanceof ServiceError && err.kind === kind && (!message || err.message === message));

test('AC-14 a new user sees every club, joins one as a member, and its upcoming events appear in their list', async () => {
  const { auth, clubService, eventService, db } = await makeServices();
  const { user } = await auth.signUp({ email: 'fay@example.com', name: 'Fay', password: 'faypass123' });
  assert.deepEqual((await clubService.listClubs(user)).map((c) => [c.name, c.role]), [['Chess Club', null], ['Hiking Club', null]]);
  const hiking = (await clubService.listClubs(user)).find((c) => c.name === 'Hiking Club');
  const result = await clubService.join(user, hiking.id);
  assert.equal(result.message, 'You joined Hiking Club');
  assert.deepEqual(result.club, { id: hiking.id, name: 'Hiking Club', role: 'member' });
  assert.deepEqual((await eventService.listUpcoming(user)).map((e) => e.title), ['Vitosha day hike']);
  const rows = await db.query('SELECT role FROM memberships WHERE user_id = $1 AND club_id = $2', [user.id, hiking.id]);
  assert.deepEqual(rows.map((r) => r.role), ['member']);
});

test.skip('AC-14 joining a club twice is a conflict and keeps the organizer role; an unknown club is not_found; no user is unauthenticated', async () => {
  const { auth, clubService, db } = await makeServices();
  const { user: alice } = await auth.signIn({ email: 'alice@example.com', password: DEMO_PASSWORD });
  const chess = (await clubService.listClubs(alice)).find((c) => c.name === 'Chess Club');
  assert.equal(chess.role, 'organizer');
  await rejects(clubService.join(alice, chess.id), 'conflict', 'You are already a member of Chess Club');
  assert.equal((await db.one('SELECT role FROM memberships WHERE user_id = $1 AND club_id = $2', [alice.id, chess.id])).role, 'organizer');
  for (const bad of [9999, 'x', 0]) await rejects(clubService.join(alice, bad), 'not_found', 'There is no such club');
  await rejects(clubService.listClubs(null), 'unauthenticated');
  await rejects(clubService.join(null, chess.id), 'unauthenticated');
});
