import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_PASSWORD } from '../src/data/seed.js';
import { eventId, startApp } from './helpers.js';

let app;
before(async () => { app = await startApp(); });

async function signedIn(email) {
  const call = app.client();
  assert.equal((await call('POST', '/api/auth/signin', { email, password: DEMO_PASSWORD })).status, 200);
  return call;
}
const rows = (title) => app.db.prepare('SELECT user_id AS userId FROM registrations WHERE event_id = ?').all(eventId(app.db, title));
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

test('AC-5 POST /api/events/:id/registration is 201 "You are registered" with the new free places', async () => {
  const call = await signedIn('bob@example.com');
  const id = eventId(app.db, 'Blitz tournament');
  const res = await call('POST', `/api/events/${id}/registration`);
  assert.equal(res.status, 201);
  assert.equal(res.body.message, 'You are registered');
  assert.deepEqual(res.body.event, { id, freePlaces: 14, registered: true });
  const list = await call('GET', '/api/events');
  assert.equal(list.body.events.find((e) => e.id === id).registered, true);
});

test('AC-15 signing up twice over HTTP is 409 and leaves one row', async () => {
  const call = await signedIn('bob@example.com');
  const res = await call('POST', `/api/events/${eventId(app.db, 'Simultaneous exhibition')}/registration`);
  assert.equal(res.status, 409);
  assert.equal(res.body.error, 'You are already registered for this event');
  assert.equal(rows('Simultaneous exhibition').filter((r) => r.userId === app.users.findByEmail('bob@example.com').id).length, 1);
});

test('AC-6 a full event is 409 "This event is full" and no row is added', async () => {
  const signup = app.client();
  const { body } = await signup('POST', '/api/auth/signup', { email: 'erin@example.com', name: 'Erin', password: 'erinpass12' });
  app.db.prepare("INSERT INTO memberships (user_id, club_id, role) SELECT ?, id, 'member' FROM clubs WHERE name = 'Chess Club'").run(body.user.id);
  const res = await signup('POST', `/api/events/${eventId(app.db, 'Simultaneous exhibition')}/registration`);
  assert.equal(res.status, 409);
  assert.equal(res.body.error, 'This event is full');
  assert.equal(rows('Simultaneous exhibition').length, 2);
});

test('AC-7 DELETE /api/events/:id/registration is 200, frees a place, and a second DELETE is 404', async () => {
  const call = await signedIn('alice@example.com');
  const id = eventId(app.db, 'Simultaneous exhibition');
  const res = await call('DELETE', `/api/events/${id}/registration`);
  assert.equal(res.status, 200);
  assert.equal(res.body.message, 'Your registration is cancelled');
  assert.deepEqual(res.body.event, { id, freePlaces: 1, registered: false });
  const again = await call('DELETE', `/api/events/${id}/registration`);
  assert.equal(again.status, 404);
  assert.equal(again.body.error, 'You are not registered for this event');
  assert.equal((await call('POST', `/api/events/${id}/registration`)).status, 201, 'the freed place can be taken again');
});

test('an unknown event id over HTTP is 404', async () => {
  const call = await signedIn('bob@example.com');
  assert.equal((await call('POST', '/api/events/9999/registration')).status, 404);
  assert.equal((await call('POST', '/api/events/abc/registration')).status, 404);
  assert.equal((await call('PUT', '/api/events/1/registration')).status, 404);
});

test('AC-18 the registration endpoints without a cookie are 401 and change nothing', async () => {
  const anon = app.client();
  const id = eventId(app.db, 'Blitz tournament');
  const before = rows('Blitz tournament').length;
  for (const [method, path] of [['POST', `/api/events/${id}/registration`], ['DELETE', `/api/events/${id}/registration`], ['GET', `/api/events/${id}/registrations`]]) {
    const res = await anon(method, path);
    assert.equal(res.status, 401, `${method} ${path}`);
    assert.equal(res.body.registrations, undefined);
  }
  assert.equal(rows('Blitz tournament').length, before);
});

test('AC-17 signing up for an event of a club you are not in is 403 and adds no row', async () => {
  const call = await signedIn('bob@example.com');
  const res = await call('POST', `/api/events/${eventId(app.db, 'Vitosha day hike')}/registration`);
  assert.equal(res.status, 403);
  assert.equal(res.body.error, 'Only members of Hiking Club can sign up for its events');
  assert.equal(rows('Vitosha day hike').length, 0);
});

test('AC-19 GET /api/events/:id/registrations is 200 for the organizer, 403 for a member, 404 for no event', async () => {
  const id = eventId(app.db, 'Simultaneous exhibition');
  const alice = await signedIn('alice@example.com');
  const ok = await alice('GET', `/api/events/${id}/registrations`);
  assert.equal(ok.status, 200);
  assert.ok(ok.body.registrations.some((r) => r.email === 'bob@example.com'));
  const bob = await signedIn('bob@example.com');
  const no = await bob('GET', `/api/events/${id}/registrations`);
  assert.equal(no.status, 403);
  assert.equal(no.body.registrations, undefined);
  assert.equal((await alice('GET', '/api/events/9999/registrations')).status, 404);
  const list = await alice('GET', '/api/events');
  assert.equal(list.body.events.find((e) => e.id === id).role, 'organizer');
});

test('AC-14 GET /api/clubs lists the clubs; POST /api/clubs/:id/membership is 201, then 409, and the events appear', async () => {
  const call = app.client();
  assert.equal((await call('POST', '/api/auth/signup', { email: 'gus@example.com', name: 'Gus', password: 'guspass123' })).status, 201);
  const { body } = await call('GET', '/api/clubs');
  const hiking = body.clubs.find((c) => c.name === 'Hiking Club');
  assert.equal(hiking.role, null);
  const joined = await call('POST', `/api/clubs/${hiking.id}/membership`);
  assert.equal(joined.status, 201);
  assert.equal(joined.body.message, 'You joined Hiking Club');
  assert.equal((await call('POST', `/api/clubs/${hiking.id}/membership`)).status, 409);
  assert.deepEqual((await call('GET', '/api/events')).body.events.map((e) => e.title), ['Vitosha day hike']);
  assert.equal((await app.client()('GET', '/api/clubs')).status, 401);
});

test('AC-9 POST /api/events by an organizer is 201 and the club members see the event', async () => {
  const alice = await signedIn('alice@example.com');
  const chess = (await alice('GET', '/api/clubs')).body.clubs.find((c) => c.name === 'Chess Club').id;
  const startsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
  const res = await alice('POST', '/api/events', { clubId: chess, title: 'Puzzle night', startsAt, place: 'Café', capacity: 8 });
  assert.equal(res.status, 201);
  assert.equal(res.body.event.title, 'Puzzle night');
  const bob = await signedIn('bob@example.com');
  assert.ok((await bob('GET', '/api/events')).body.events.some((e) => e.title === 'Puzzle night'));
  const edited = await alice('PUT', `/api/events/${res.body.event.id}`, { title: 'Puzzle night II', startsAt, place: 'Café', capacity: 8 });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.event.title, 'Puzzle night II');
  assert.equal((await alice('POST', '/api/events', { clubId: chess, title: '' })).status, 400);
});

test('AC-8 a member gets 403 for POST /api/events and PUT /api/events/:id, and no event row changes', async () => {
  const bob = await signedIn('bob@example.com');
  const chess = (await bob('GET', '/api/clubs')).body.clubs.find((c) => c.name === 'Chess Club').id;
  const count = () => app.db.prepare('SELECT COUNT(*) AS n FROM events').get().n;
  const before = count();
  const startsAt = new Date(Date.now() + 86_400_000).toISOString();
  const created = await bob('POST', '/api/events', { clubId: chess, title: 'Mine', startsAt, place: 'Here', capacity: 3 });
  assert.equal(created.status, 403);
  const id = eventId(app.db, 'Blitz tournament');
  const edited = await bob('PUT', `/api/events/${id}`, { title: 'Hacked', startsAt, place: 'Here', capacity: 3 });
  assert.equal(edited.status, 403);
  assert.equal(count(), before);
  assert.equal(app.db.prepare('SELECT title FROM events WHERE id = ?').get(id).title, 'Blitz tournament');
  assert.equal((await app.client()('POST', '/api/events', {})).status, 401);
});

test('AC-10 with the model down, POST /api/events/suggestion gives a fallback within 9 s and the form still saves', async () => {
  const down = await startApp({ model: { generate: async () => { throw new Error('model provider answered 503'); } } });
  try {
    const alice = down.client();
    await alice('POST', '/api/auth/signin', { email: 'alice@example.com', password: DEMO_PASSWORD });
    const chess = (await alice('GET', '/api/clubs')).body.clubs.find((c) => c.name === 'Chess Club').id;
    const form = { clubId: chess, title: 'Rapid', startsAt: '2026-12-24T18:00:00.000Z', place: 'Hall', notes: '' };
    const started = Date.now();
    const res = await alice('POST', '/api/events/suggestion', form);
    assert.ok(Date.now() - started < 9000);
    assert.equal(res.status, 200);
    assert.equal(res.body.source, 'fallback');
    const saved = await alice('POST', '/api/events', { ...form, capacity: 4, description: res.body.description });
    assert.equal(saved.status, 201);
    assert.equal(saved.body.event.description, 'Rapid: 2026-12-24 at 18:00 UTC, Hall.');
    const bob = down.client();
    await bob('POST', '/api/auth/signin', { email: 'bob@example.com', password: DEMO_PASSWORD });
    assert.equal((await bob('POST', '/api/events/suggestion', form)).status, 403);
  } finally {
    await down.close();
  }
});
