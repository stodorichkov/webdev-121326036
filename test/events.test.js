import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ServiceError } from '../src/services/errors.js';
import { DEMO_PASSWORD } from '../src/data/seed.js';
import { eventId, makeServices, NOW } from './helpers.js';

const rejects = (fn, kind, message) =>
  assert.throws(fn, (err) => err instanceof ServiceError && err.kind === kind && (!message || err.message === message));

const later = new Date(NOW.getTime() + 5 * 24 * 60 * 60 * 1000).toISOString();

function setup() {
  const s = makeServices();
  const signIn = (email) => s.auth.signIn({ email, password: DEMO_PASSWORD }).user;
  const club = (name) => s.db.prepare('SELECT id FROM clubs WHERE name = ?').get(name).id;
  const count = () => s.db.prepare('SELECT COUNT(*) AS n FROM events').get().n;
  const row = (id) => s.db.prepare('SELECT * FROM events WHERE id = ?').get(id);
  return { ...s, alice: signIn('alice@example.com'), bob: signIn('bob@example.com'), club, count, row };
}

const input = (clubId, extra = {}) => ({ clubId, title: ' Endgame workshop ', startsAt: later, place: 'Room 1201', capacity: 10, description: 'Rook endings.', ...extra });

test('AC-9 an organizer creates an event and the members of the club see it in their list', () => {
  const { eventService, alice, bob, club } = setup();
  const { message, event } = eventService.create(alice, input(club('Chess Club')));
  assert.equal(message, 'The event is published');
  assert.equal(event.title, 'Endgame workshop');
  assert.equal(event.startsAt, later);
  assert.equal(event.taken, 0);
  assert.ok(eventService.listUpcoming(bob).some((e) => e.id === event.id && e.freePlaces === 10));
});

test('AC-8 a member who is not an organizer is forbidden to create or edit, and no event row changes', () => {
  const { eventService, alice, bob, club, count, row, db } = setup();
  const before = count();
  rejects(() => eventService.create(bob, input(club('Chess Club'))), 'forbidden', 'Only organizers of Chess Club can create its events');
  rejects(() => eventService.create(alice, input(club('Hiking Club'))), 'forbidden', 'Only organizers of Hiking Club can create its events');
  assert.equal(count(), before);
  const blitz = eventId(db, 'Blitz tournament');
  const original = row(blitz);
  rejects(() => eventService.update(bob, blitz, input(null, { title: 'Hacked' })), 'forbidden', 'Only organizers of Chess Club can edit its events');
  assert.deepEqual(row(blitz), original);
});

test('AC-8 an organizer edits an event of their club; the capacity cannot drop below the places taken', () => {
  const { eventService, alice, db, row } = setup();
  const sim = eventId(db, 'Simultaneous exhibition');
  const { message, event } = eventService.update(alice, sim, input(null, { title: 'Simul', capacity: 5, description: '' }));
  assert.equal(message, 'The event is saved');
  assert.equal(event.title, 'Simul');
  assert.equal(event.capacity, 5);
  rejects(() => eventService.update(alice, sim, input(null, { capacity: 1 })), 'conflict', 'The capacity cannot be lower than the 2 members already registered');
  assert.equal(row(sim).capacity, 5);
});

test('AC-9 an event needs a title, a future start, a place and a capacity of at least 1', () => {
  const { eventService, alice, club, count } = setup();
  const chess = club('Chess Club');
  const before = count();
  const cases = [
    [{ title: '' }, 'Enter a title of at most 120 characters'],
    [{ title: 'x'.repeat(121) }, 'Enter a title of at most 120 characters'],
    [{ startsAt: 'soon' }, 'Enter the date and time the event starts'],
    [{ startsAt: undefined }, 'Enter the date and time the event starts'],
    [{ startsAt: NOW.toISOString() }, 'The event must start in the future'],
    [{ place: ' ' }, 'Enter the place of at most 200 characters'],
    [{ place: 'x'.repeat(201) }, 'Enter the place of at most 200 characters'],
    [{ capacity: 0 }, 'The capacity must be a whole number of at least 1'],
    [{ capacity: 2.5 }, 'The capacity must be a whole number of at least 1'],
    [{ capacity: 10001 }, 'The capacity must be a whole number of at least 1'],
    [{ description: 'x'.repeat(601) }, 'The description can be at most 600 characters'],
  ];
  for (const [extra, message] of cases) rejects(() => eventService.create(alice, input(chess, extra)), 'invalid', message);
  assert.equal(eventService.create(alice, { clubId: chess, title: 'T', startsAt: later, place: 'P', capacity: '3' }).event.description, '');
  assert.equal(count(), before + 1);
});

test('AC-8 an unknown club or event is not_found, and no user is unauthenticated', () => {
  const { eventService, alice } = setup();
  rejects(() => eventService.create(alice, input(9999)), 'not_found', 'There is no such club');
  rejects(() => eventService.create(alice, {}), 'not_found', 'There is no such club');
  rejects(() => eventService.create(alice, null), 'not_found');
  rejects(() => eventService.update(alice, 9999, input(null)), 'not_found', 'There is no such event');
  rejects(() => eventService.update(alice, 'abc', input(null)), 'not_found', 'There is no such event');
  rejects(() => eventService.create(null, input(1)), 'unauthenticated');
  rejects(() => eventService.update(null, 1, input(null)), 'unauthenticated');
});

test('AC-9 cleanEvent refuses a missing body with the first readable message', async () => {
  const { cleanEvent } = await import('../src/services/events.js');
  rejects(() => cleanEvent(null, NOW), 'invalid', 'Enter a title of at most 120 characters');
  rejects(() => cleanEvent({ title: 'T', startsAt: later }, NOW), 'invalid', 'Enter the place of at most 200 characters');
});
