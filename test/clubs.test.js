import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ServiceError } from '../src/services/errors.js';
import { DEMO_PASSWORD } from '../src/data/seed.js';
import { makeServices } from './helpers.js';

const rejects = (fn, kind, message) =>
  assert.throws(fn, (err) => err instanceof ServiceError && err.kind === kind && (!message || err.message === message));

test('AC-14 a new user sees every club, joins one as a member, and its upcoming events appear in their list', () => {
  const { auth, clubService, eventService, db } = makeServices();
  const { user } = auth.signUp({ email: 'fay@example.com', name: 'Fay', password: 'faypass123' });
  assert.deepEqual(clubService.listClubs(user).map((c) => [c.name, c.role]), [['Chess Club', null], ['Hiking Club', null]]);
  const hiking = clubService.listClubs(user).find((c) => c.name === 'Hiking Club');
  const result = clubService.join(user, hiking.id);
  assert.equal(result.message, 'You joined Hiking Club');
  assert.deepEqual(result.club, { id: hiking.id, name: 'Hiking Club', role: 'member' });
  assert.deepEqual(eventService.listUpcoming(user).map((e) => e.title), ['Vitosha day hike']);
  const rows = db.prepare('SELECT role FROM memberships WHERE user_id = ? AND club_id = ?').all(user.id, hiking.id);
  assert.deepEqual(rows.map((r) => r.role), ['member']);
});

test('AC-14 joining a club twice is a conflict and keeps the organizer role; an unknown club is not_found; no user is unauthenticated', () => {
  const { auth, clubService, db } = makeServices();
  const { user: alice } = auth.signIn({ email: 'alice@example.com', password: DEMO_PASSWORD });
  const chess = clubService.listClubs(alice).find((c) => c.name === 'Chess Club');
  assert.equal(chess.role, 'organizer');
  rejects(() => clubService.join(alice, chess.id), 'conflict', 'You are already a member of Chess Club');
  assert.equal(db.prepare('SELECT role FROM memberships WHERE user_id = ? AND club_id = ?').get(alice.id, chess.id).role, 'organizer');
  for (const bad of [9999, 'x', 0]) rejects(() => clubService.join(alice, bad), 'not_found', 'There is no such club');
  rejects(() => clubService.listClubs(null), 'unauthenticated');
  rejects(() => clubService.join(null, chess.id), 'unauthenticated');
});
