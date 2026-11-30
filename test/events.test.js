import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ServiceError } from '../src/services/errors.js';
import { cleanEvent } from '../src/services/events.js';
import { DEMO_PASSWORD } from '../src/data/seed.js';
import { clubId, count, eventId, makeServices, NOW } from './helpers.js';

const rejects = (promise, kind, message) =>
  assert.rejects(promise, (err) => err instanceof ServiceError && err.kind === kind && (!message || err.message === message));

const later = new Date(NOW.getTime() + 5 * 24 * 60 * 60 * 1000).toISOString();

async function setup() {
  const s = await makeServices();
  const signIn = async (email) => (await s.auth.signIn({ email, password: DEMO_PASSWORD })).user;
  const club = (name) => clubId(s.db, name);
  const events = () => count(s.db, 'SELECT COUNT(*)::int AS n FROM events');
  const row = (id) => s.db.one('SELECT * FROM events WHERE id = $1', [id]);
  return { ...s, alice: await signIn('alice@example.com'), bob: await signIn('bob@example.com'), club, events, row };
}

const input = (clubId, extra = {}) => ({ clubId, title: ' Endgame workshop ', startsAt: later, place: 'Room 1201', capacity: 10, description: 'Rook endings.', ...extra });

test('AC-9 an organizer creates an event and the members of the club see it in their list', async () => {
  const { eventService, alice, bob, club } = await setup();
  const { message, event } = await eventService.create(alice, input(await club('Chess Club')));
  assert.equal(message, 'The event is published');
  assert.equal(event.title, 'Endgame workshop');
  assert.equal(event.startsAt, later);
  assert.equal(event.taken, 0);
  assert.ok((await eventService.listUpcoming(bob)).some((e) => e.id === event.id && e.freePlaces === 10));
});

test('AC-8 a member who is not an organizer is forbidden to create or edit, and no event row changes', async () => {
  const { eventService, alice, bob, club, events, row, db } = await setup();
  const before = await events();
  await rejects(eventService.create(bob, input(await club('Chess Club'))), 'forbidden', 'Only organizers of Chess Club can create its events');
  await rejects(eventService.create(alice, input(await club('Hiking Club'))), 'forbidden', 'Only organizers of Hiking Club can create its events');
  assert.equal(await events(), before);
  const blitz = await eventId(db, 'Blitz tournament');
  const original = await row(blitz);
  await rejects(eventService.update(bob, blitz, input(null, { title: 'Hacked' })), 'forbidden', 'Only organizers of Chess Club can edit its events');
  assert.deepEqual(await row(blitz), original);
});

test('AC-8 an organizer edits an event of their club; the capacity cannot drop below the places taken', async () => {
  const { eventService, alice, db, row } = await setup();
  const sim = await eventId(db, 'Simultaneous exhibition');
  const { message, event } = await eventService.update(alice, sim, input(null, { title: 'Simul', capacity: 5, description: '' }));
  assert.equal(message, 'The event is saved');
  assert.equal(event.title, 'Simul');
  assert.equal(event.capacity, 5);
  await rejects(eventService.update(alice, sim, input(null, { capacity: 1 })), 'conflict', 'The capacity cannot be lower than the 2 members already registered');
  assert.equal((await row(sim)).capacity, 5);
});

test('AC-9 an event needs a title, a future start, a place and a capacity of at least 1', async () => {
  const { eventService, alice, club, events } = await setup();
  const chess = await club('Chess Club');
  const before = await events();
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
  for (const [extra, message] of cases) await rejects(eventService.create(alice, input(chess, extra)), 'invalid', message);
  assert.equal((await eventService.create(alice, { clubId: chess, title: 'T', startsAt: later, place: 'P', capacity: '3' })).event.description, '');
  assert.equal(await events(), before + 1);
});

test('AC-8 an unknown club or event is not_found, and no user is unauthenticated', async () => {
  const { eventService, alice } = await setup();
  await rejects(eventService.create(alice, input(9999)), 'not_found', 'There is no such club');
  await rejects(eventService.create(alice, {}), 'not_found', 'There is no such club');
  await rejects(eventService.create(alice, null), 'not_found');
  await rejects(eventService.update(alice, 9999, input(null)), 'not_found', 'There is no such event');
  await rejects(eventService.update(alice, 'abc', input(null)), 'not_found', 'There is no such event');
  await rejects(eventService.create(null, input(1)), 'unauthenticated');
  await rejects(eventService.update(null, 1, input(null)), 'unauthenticated');
});

test('AC-9 cleanEvent refuses a missing body with the first readable message', () => {
  const throwsKind = (fn, message) => assert.throws(fn, (err) => err instanceof ServiceError && err.kind === 'invalid' && err.message === message);
  throwsKind(() => cleanEvent(null, NOW), 'Enter a title of at most 120 characters');
  throwsKind(() => cleanEvent({ title: 'T', startsAt: later }, NOW), 'Enter the place of at most 200 characters');
});
