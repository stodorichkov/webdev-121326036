import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ServiceError } from '../src/services/errors.js';
import { createRegistrationService } from '../src/services/registrations.js';
import { createRegistrationRepo } from '../src/data/registrations.js';
import { DEMO_PASSWORD } from '../src/data/seed.js';
import { clubId, eventId, makeServices, NOW } from './helpers.js';

const rejects = (promise, kind, message) =>
  assert.rejects(promise, (err) => err instanceof ServiceError && err.kind === kind && (!message || err.message === message));

async function setup() {
  const s = await makeServices();
  const signIn = async (email) => (await s.auth.signIn({ email, password: DEMO_PASSWORD })).user;
  const id = (t) => eventId(s.db, t);
  const rows = async (title) => s.db.query('SELECT user_id AS "userId" FROM registrations WHERE event_id = $1', [await id(title)]);
  return { ...s, bob: await signIn('bob@example.com'), alice: await signIn('alice@example.com'), id, rows };
}

test('AC-5 a member signs up for an event with free places: "You are registered" and exactly one new row', async () => {
  const { registrationService, bob, id, rows } = await setup();
  const before = (await rows('Blitz tournament')).length;
  const result = await registrationService.register(bob, await id('Blitz tournament'));
  assert.equal(result.message, 'You are registered');
  assert.deepEqual(result.event, { id: await id('Blitz tournament'), freePlaces: 14, registered: true });
  assert.equal((await rows('Blitz tournament')).length, before + 1);
  assert.equal((await rows('Blitz tournament')).filter((r) => r.userId === bob.id).length, 1);
});

test('AC-6 a full event is refused with "This event is full" and no new row', async () => {
  const { registrationService, auth, db, id, rows } = await setup();
  const { user: carol } = await auth.signUp({ email: 'carol@example.com', name: 'Carol', password: 'carolpass1' });
  await db.run("INSERT INTO memberships (user_id, club_id, role) VALUES ($1, $2, 'member')", [carol.id, await clubId(db, 'Chess Club')]);
  await rejects(registrationService.register(carol, await id('Simultaneous exhibition')), 'conflict', 'This event is full');
  assert.equal((await rows('Simultaneous exhibition')).length, 2);
});

test('AC-6 AC-15 when the database refuses a racing insert, the same messages come back', async () => {
  const event = { id: 1, clubName: 'X', startsAt: '2999-01-01T00:00:00Z', capacity: 5, taken: 0, registered: false, role: 'member' };
  const fake = (outcome) => ({ findEventFor: async () => event, insert: async () => outcome });
  const user = { id: 9 };
  await rejects(createRegistrationService({ registrations: fake('full') }).register(user, 1), 'conflict', 'This event is full');
  await rejects(createRegistrationService({ registrations: fake('duplicate') }).register(user, 1), 'conflict', 'You are already registered for this event');
});

test('AC-7 cancelling your own registration frees one place and removes your row', async () => {
  const { registrationService, bob, id, rows } = await setup();
  const result = await registrationService.cancel(bob, await id('Simultaneous exhibition'));
  assert.equal(result.message, 'Your registration is cancelled');
  assert.deepEqual(result.event, { id: await id('Simultaneous exhibition'), freePlaces: 1, registered: false });
  assert.ok(!(await rows('Simultaneous exhibition')).some((r) => r.userId === bob.id));
});

test('AC-7 cancelling a registration that does not exist is not_found and changes nothing', async () => {
  const { registrationService, bob, id, rows } = await setup();
  await rejects(registrationService.cancel(bob, await id('Blitz tournament')), 'not_found', 'You are not registered for this event');
  assert.equal((await rows('Blitz tournament')).length, 1);
});

test('AC-15 signing up twice is refused and leaves one row', async () => {
  const { registrationService, bob, id, rows } = await setup();
  await rejects(registrationService.register(bob, await id('Simultaneous exhibition')), 'conflict', 'You are already registered for this event');
  assert.equal((await rows('Simultaneous exhibition')).filter((r) => r.userId === bob.id).length, 1);
});

test('AC-16 an event that has started can be neither joined nor cancelled', async () => {
  const { registrationService, alice, bob, db, id, rows } = await setup();
  await rejects(registrationService.register(bob, await id('Last month opening lecture')), 'conflict', 'This event has already started');
  await db.run('UPDATE events SET starts_at = $1 WHERE id = $2', [NOW.toISOString(), await id('Blitz tournament')]);
  await rejects(registrationService.cancel(alice, await id('Blitz tournament')), 'conflict', 'This event has already started');
  assert.equal((await rows('Blitz tournament')).length, 1);
  assert.equal((await rows('Last month opening lecture')).length, 0);
});

test('an unknown or malformed event id is not_found', async () => {
  const { registrationService, bob } = await setup();
  for (const bad of [9999, 'abc', 0, -1, 1.5, undefined]) {
    await rejects(registrationService.register(bob, bad), 'not_found', 'There is no such event');
  }
  await rejects(registrationService.cancel(bob, 9999), 'not_found', 'There is no such event');
});

test('the registration service uses the real clock when none is passed', async () => {
  const service = createRegistrationService({ registrations: { findEventFor: async () => ({ id: 1, role: 'member', startsAt: '2000-01-01T00:00:00Z' }) } });
  await rejects(service.register({ id: 1 }, 1), 'conflict', 'This event has already started');
});

test('AC-20 the data layer turns the capacity trigger and the primary key into "full" and "duplicate"', async () => {
  const { db, bob, alice, id } = await setup();
  const repo = createRegistrationRepo(db);
  const dan = (await db.one("INSERT INTO users (email, name) VALUES ('dan@example.com', 'Dan') RETURNING id")).id;
  assert.equal(await repo.insert(dan, await id('Simultaneous exhibition')), 'full');
  assert.equal(await repo.insert(alice.id, await id('Blitz tournament')), 'duplicate');
  await assert.rejects(repo.insert(bob.id, 9999), /foreign key/);
});

test('AC-17 a signed-in user who is not a member of the club is forbidden and no row appears', async () => {
  const { registrationService, bob, id, rows } = await setup();
  await rejects(registrationService.register(bob, await id('Vitosha day hike')), 'forbidden', 'Only members of Hiking Club can sign up for its events');
  assert.equal((await rows('Vitosha day hike')).length, 0);
});

test('AC-18 no user is unauthenticated for every registration action, and nothing changes', async () => {
  const { registrationService, id, rows } = await setup();
  const blitz = await id('Blitz tournament');
  await rejects(registrationService.register(null, blitz), 'unauthenticated');
  await rejects(registrationService.cancel(undefined, blitz), 'unauthenticated');
  await rejects(registrationService.listRegistrations(null, blitz), 'unauthenticated');
  assert.equal((await rows('Blitz tournament')).length, 1);
});

test('AC-19 an organizer sees who is registered; a plain member is forbidden; an unknown event is not_found', async () => {
  const { registrationService, alice, bob, id } = await setup();
  const list = await registrationService.listRegistrations(alice, await id('Simultaneous exhibition'));
  assert.deepEqual(list.map((r) => [r.name, r.email]), [['Alice Organizer', 'alice@example.com'], ['Bob Member', 'bob@example.com']]);
  assert.ok(list.every((r) => /^\d{4}-\d\d-\d\dT/.test(r.registeredAt)));
  await rejects(registrationService.listRegistrations(bob, await id('Simultaneous exhibition')), 'forbidden', 'Only organizers of Chess Club can see who is registered');
  await rejects(registrationService.listRegistrations(alice, await id('Vitosha day hike')), 'forbidden', 'Only organizers of Hiking Club can see who is registered');
  await rejects(registrationService.listRegistrations(alice, 9999), 'not_found');
  assert.deepEqual(await registrationService.listRegistrations(alice, await id('Last month opening lecture')), []);
});

test('AC-6 the service refuses a full event itself, before it asks the database to insert', async () => {
  const event = { id: 1, clubName: 'X', startsAt: '2999-01-01T00:00:00Z', capacity: 2, taken: 2, registered: false, role: 'member' };
  let inserted = false;
  const service = createRegistrationService({ registrations: { findEventFor: async () => event, insert: async () => { inserted = true; return 'ok'; } } });
  await rejects(service.register({ id: 9 }, 1), 'conflict', 'This event is full');
  assert.equal(inserted, false);
});

test('AC-20 two sign-ups racing for the last place: exactly one wins', async () => {
  const { registrationService, auth, db, id, rows } = await setup();
  const chess = await clubId(db, 'Chess Club');
  const sim = await id('Simultaneous exhibition');
  await db.run('UPDATE events SET capacity = 3 WHERE id = $1', [sim]);
  const racers = [];
  for (const name of ['eve', 'fay']) {
    const { user } = await auth.signUp({ email: `${name}@example.com`, name, password: 'racepass12' });
    await db.run("INSERT INTO memberships (user_id, club_id, role) VALUES ($1, $2, 'member')", [user.id, chess]);
    racers.push(user);
  }
  const results = await Promise.allSettled(racers.map((u) => registrationService.register(u, sim)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.find((r) => r.status === 'rejected').reason.message, 'This event is full');
  assert.equal((await rows('Simultaneous exhibition')).length, 3);
});
