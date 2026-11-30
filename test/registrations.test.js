import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ServiceError } from '../src/services/errors.js';
import { createRegistrationService } from '../src/services/registrations.js';
import { DEMO_PASSWORD } from '../src/data/seed.js';
import { eventId, makeServices, NOW } from './helpers.js';

const rejects = (fn, kind, message) =>
  assert.throws(fn, (err) => err instanceof ServiceError && err.kind === kind && (!message || err.message === message));

function setup() {
  const s = makeServices();
  const signIn = (email) => s.auth.signIn({ email, password: DEMO_PASSWORD }).user;
  const rows = (title) => s.db.prepare('SELECT user_id AS userId FROM registrations WHERE event_id = ?').all(eventId(s.db, title));
  return { ...s, bob: signIn('bob@example.com'), alice: signIn('alice@example.com'), id: (t) => eventId(s.db, t), rows };
}

test('AC-5 a member signs up for an event with free places: "You are registered" and exactly one new row', () => {
  const { registrationService, bob, id, rows } = setup();
  const before = rows('Blitz tournament').length;
  const result = registrationService.register(bob, id('Blitz tournament'));
  assert.equal(result.message, 'You are registered');
  assert.deepEqual(result.event, { id: id('Blitz tournament'), freePlaces: 14, registered: true });
  assert.equal(rows('Blitz tournament').length, before + 1);
  assert.equal(rows('Blitz tournament').filter((r) => r.userId === bob.id).length, 1);
});

test('AC-6 a full event is refused with "This event is full" and no new row', () => {
  const { registrationService, auth, db, id, rows } = setup();
  const { user: carol } = auth.signUp({ email: 'carol@example.com', name: 'Carol', password: 'carolpass1' });
  db.prepare("INSERT INTO memberships (user_id, club_id, role) SELECT ?, id, 'member' FROM clubs WHERE name = 'Chess Club'").run(carol.id);
  rejects(() => registrationService.register(carol, id('Simultaneous exhibition')), 'conflict', 'This event is full');
  assert.equal(rows('Simultaneous exhibition').length, 2);
});

test('AC-6 AC-15 when the database refuses a racing insert, the same messages come back', () => {
  const event = { id: 1, clubName: 'X', startsAt: '2999-01-01T00:00:00Z', capacity: 5, taken: 0, registered: false, role: 'member' };
  const fake = (outcome) => ({ findEventFor: () => event, insert: () => outcome });
  const user = { id: 9 };
  rejects(() => createRegistrationService({ registrations: fake('full') }).register(user, 1), 'conflict', 'This event is full');
  rejects(() => createRegistrationService({ registrations: fake('duplicate') }).register(user, 1), 'conflict', 'You are already registered for this event');
});

test('AC-7 cancelling your own registration frees one place and removes your row', () => {
  const { registrationService, bob, id, rows } = setup();
  const result = registrationService.cancel(bob, id('Simultaneous exhibition'));
  assert.equal(result.message, 'Your registration is cancelled');
  assert.deepEqual(result.event, { id: id('Simultaneous exhibition'), freePlaces: 1, registered: false });
  assert.ok(!rows('Simultaneous exhibition').some((r) => r.userId === bob.id));
});

test('AC-7 cancelling a registration that does not exist is not_found and changes nothing', () => {
  const { registrationService, bob, id, rows } = setup();
  rejects(() => registrationService.cancel(bob, id('Blitz tournament')), 'not_found', 'You are not registered for this event');
  assert.equal(rows('Blitz tournament').length, 1);
});

test('AC-15 signing up twice is refused and leaves one row', () => {
  const { registrationService, bob, id, rows } = setup();
  rejects(() => registrationService.register(bob, id('Simultaneous exhibition')), 'conflict', 'You are already registered for this event');
  assert.equal(rows('Simultaneous exhibition').filter((r) => r.userId === bob.id).length, 1);
});

test('AC-16 an event that has started can be neither joined nor cancelled', () => {
  const { registrationService, alice, bob, db, id, rows } = setup();
  const past = id('Last month opening lecture');
  rejects(() => registrationService.register(bob, past), 'conflict', 'This event has already started');
  db.prepare('UPDATE events SET starts_at = ? WHERE id = ?').run(NOW.toISOString(), id('Blitz tournament'));
  rejects(() => registrationService.cancel(alice, id('Blitz tournament')), 'conflict', 'This event has already started');
  assert.equal(rows('Blitz tournament').length, 1);
  assert.equal(rows('Last month opening lecture').length, 0);
});

test('an unknown or malformed event id is not_found', () => {
  const { registrationService, bob } = setup();
  for (const bad of [9999, 'abc', 0, -1, 1.5, undefined]) {
    rejects(() => registrationService.register(bob, bad), 'not_found', 'There is no such event');
  }
  rejects(() => registrationService.cancel(bob, 9999), 'not_found', 'There is no such event');
});

test('the registration service uses the real clock when none is passed', () => {
  const { registrationService, bob } = setup();
  const service = createRegistrationService({ registrations: { findEventFor: () => ({ id: 1, role: 'member', startsAt: '2000-01-01T00:00:00Z' }) } });
  rejects(() => service.register(bob, 1), 'conflict', 'This event has already started');
  assert.ok(registrationService);
});

test('AC-20 the data layer turns the capacity trigger and the primary key into "full" and "duplicate"', async () => {
  const { createRegistrationRepo } = await import('../src/data/registrations.js');
  const { db, bob, alice, id } = setup();
  const repo = createRegistrationRepo(db);
  const { lastInsertRowid } = db.prepare("INSERT INTO users (email, name) VALUES ('dan@example.com', 'Dan')").run();
  assert.equal(repo.insert(Number(lastInsertRowid), id('Simultaneous exhibition')), 'full');
  assert.equal(repo.insert(alice.id, id('Blitz tournament')), 'duplicate');
  assert.throws(() => repo.insert(bob.id, 9999), /FOREIGN KEY/);
});

test('AC-17 a signed-in user who is not a member of the club is forbidden and no row appears', () => {
  const { registrationService, bob, id, rows } = setup();
  rejects(() => registrationService.register(bob, id('Vitosha day hike')), 'forbidden', 'Only members of Hiking Club can sign up for its events');
  assert.equal(rows('Vitosha day hike').length, 0);
});

test('AC-18 no user is unauthenticated for every registration action, and nothing changes', () => {
  const { registrationService, id, rows } = setup();
  const blitz = id('Blitz tournament');
  rejects(() => registrationService.register(null, blitz), 'unauthenticated');
  rejects(() => registrationService.cancel(undefined, blitz), 'unauthenticated');
  rejects(() => registrationService.listRegistrations(null, blitz), 'unauthenticated');
  assert.equal(rows('Blitz tournament').length, 1);
});

test('AC-19 an organizer sees who is registered; a plain member is forbidden; an unknown event is not_found', () => {
  const { registrationService, alice, bob, id } = setup();
  const list = registrationService.listRegistrations(alice, id('Simultaneous exhibition'));
  assert.deepEqual(list.map((r) => [r.name, r.email]), [['Alice Organizer', 'alice@example.com'], ['Bob Member', 'bob@example.com']]);
  assert.ok(list.every((r) => r.registeredAt));
  rejects(() => registrationService.listRegistrations(bob, id('Simultaneous exhibition')), 'forbidden', 'Only organizers of Chess Club can see who is registered');
  rejects(() => registrationService.listRegistrations(alice, id('Vitosha day hike')), 'forbidden', 'Only organizers of Hiking Club can see who is registered');
  rejects(() => registrationService.listRegistrations(alice, 9999), 'not_found');
  assert.deepEqual(registrationService.listRegistrations(alice, id('Last month opening lecture')), []);
});

test('AC-6 the service refuses a full event itself, before it asks the database to insert', () => {
  const event = { id: 1, clubName: 'X', startsAt: '2999-01-01T00:00:00Z', capacity: 2, taken: 2, registered: false, role: 'member' };
  let inserted = false;
  const service = createRegistrationService({ registrations: { findEventFor: () => event, insert: () => { inserted = true; return 'ok'; } } });
  rejects(() => service.register({ id: 9 }, 1), 'conflict', 'This event is full');
  assert.equal(inserted, false);
});
