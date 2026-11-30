import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { createMcpHandler, serve } from '../mcp-server/server.js';
import { DEMO_PASSWORD } from '../src/data/seed.js';
import { clubId, eventId, makeServices, startApp } from './helpers.js';

async function setup() {
  const services = await makeServices();
  const token = async (email) => (await services.auth.signIn({ email, password: DEMO_PASSWORD })).session.token;
  const call = (tok) => {
    const handle = createMcpHandler({ services, token: tok });
    let id = 0;
    return async (name, args = {}) => (await handle({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } })).result;
  };
  const rows = async (title) => (await services.db.one('SELECT COUNT(*)::int AS n FROM registrations WHERE event_id = $1', [await eventId(services.db, title)])).n;
  return { ...services, token, call, rows };
}

test('AC-12 register_for_event refuses a full event with the same message as the HTTP API, and adds no row', async () => {
  const { auth, db, clubService, call, rows } = await setup();
  const { user, session } = await auth.signUp({ email: 'hal@example.com', name: 'Hal', password: 'halpass123' });
  await clubService.join(user, await clubId(db, 'Chess Club'));
  const sim = await eventId(db, 'Simultaneous exhibition');
  const result = await call(session.token)('register_for_event', { event_id: sim });
  assert.equal(result.isError, true);
  assert.equal(await rows('Simultaneous exhibition'), 2);

  const http = await startApp();
  try {
    const client = http.client();
    await client('POST', '/api/auth/signup', { email: 'hal@example.com', name: 'Hal', password: 'halpass123' });
    await client('POST', `/api/clubs/${await clubId(http.db, 'Chess Club')}/membership`);
    const res = await client('POST', `/api/events/${sim}/registration`);
    assert.equal(res.status, 409);
    assert.equal(result.content[0].text, res.body.error, 'one rule, one message, two front doors');
    assert.equal(res.body.error, 'This event is full');
  } finally {
    await http.close();
  }
});

test('AC-12 the MCP tools act as the user behind the token, with the same rules as the API', async () => {
  const { call, token, db, rows } = await setup();
  const bob = call(await token('bob@example.com'));
  const alice = call(await token('alice@example.com'));
  const blitz = await eventId(db, 'Blitz tournament');

  const listed = JSON.parse((await bob('list_upcoming_events')).content[0].text);
  assert.deepEqual(listed.map((e) => e.title), ['Blitz tournament', 'Simultaneous exhibition']);

  assert.equal(JSON.parse((await bob('register_for_event', { event_id: blitz })).content[0].text).message, 'You are registered');
  assert.equal(await rows('Blitz tournament'), 2);
  assert.equal((await bob('register_for_event', { event_id: blitz })).content[0].text, 'You are already registered for this event');
  assert.equal(JSON.parse((await bob('cancel_registration', { event_id: blitz })).content[0].text).event.freePlaces, 15);

  const forbidden = await bob('list_event_registrations', { event_id: blitz });
  assert.equal(forbidden.isError, true);
  assert.equal(forbidden.content[0].text, 'Only organizers of Chess Club can see who is registered');
  const who = JSON.parse((await alice('list_event_registrations', { event_id: blitz })).content[0].text);
  assert.deepEqual(who.registrations.map((r) => r.email), ['alice@example.com']);

  const hike = await bob('register_for_event', { event_id: await eventId(db, 'Vitosha day hike') });
  assert.equal(hike.content[0].text, 'Only members of Hiking Club can sign up for its events');
});

test('AC-12 without a valid MCP_TOKEN every project tool answers "sign in" and changes nothing', async () => {
  const { call, db, rows } = await setup();
  for (const tok of [null, 'forged-token']) {
    const anon = call(tok);
    assert.equal((await anon('list_upcoming_events')).isError, true);
    const res = await anon('register_for_event', { event_id: await eventId(db, 'Blitz tournament') });
    assert.equal(res.content[0].text, 'Sign in to sign up for events');
  }
  assert.equal(await rows('Blitz tournament'), 1);
});

test('the MCP protocol: handshake, tool list, lecture tool, errors and notifications', async () => {
  const services = await makeServices();
  const handle = createMcpHandler({ services, token: null });
  const init = (await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })).result;
  assert.equal(init.serverInfo.name, 'clubseats');
  assert.ok(init.capabilities.tools);
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.deepEqual((await handle({ jsonrpc: '2.0', id: 2, method: 'ping' })).result, {});
  const names = (await handle({ jsonrpc: '2.0', id: 3, method: 'tools/list' })).result.tools.map((t) => t.name);
  assert.deepEqual(names, ['find_lecture', 'list_upcoming_events', 'register_for_event', 'cancel_registration', 'list_event_registrations']);
  const call = (params) => handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params });
  assert.match((await call({ name: 'find_lecture', arguments: { number: 2 } })).result.content[0].text, /Agent anatomy and MCP/);
  assert.equal((await call({ name: 'find_lecture', arguments: { number: 99 } })).result.isError, true);
  assert.equal((await call({ name: 'toString' })).error.code, -32602);
  assert.equal((await call({ name: 'list_upcoming_events' })).result.isError, true);
  assert.equal((await handle({ jsonrpc: '2.0', id: 5, method: 'nope' })).error.code, -32601);
  assert.equal((await handle({ id: 6, method: 'tools/list' })).error.code, -32600);
  assert.equal(await handle({ method: 'x' }), null);
  assert.equal(await handle(null), null);

  services.eventService.listUpcoming = async () => { throw new Error('boom'); };
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal((await call({ name: 'list_upcoming_events' })).result.content[0].text, 'Something went wrong on the server. Try again.');
  } finally {
    console.error = original;
  }
});

test('serve() answers in order on stdout and reports a parse error', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const lines = serve({ services: await makeServices(), token: null, input, output });
  const replies = [];
  output.on('data', (chunk) => replies.push(...chunk.toString().trim().split('\n').map((l) => JSON.parse(l))));
  input.write('{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n\n{not json\n{"jsonrpc":"2.0","method":"notifications/initialized"}\n{"jsonrpc":"2.0","id":3,"method":"ping"}\n');
  input.end();
  await lines.done();
  assert.deepEqual(replies.map((r) => r.id), [1, null, 3]);
  assert.equal(replies[1].error.code, -32700);
});

test('without a database the MCP server still answers find_lecture, and the project tools say why they cannot', async () => {
  const env = { ...process.env, DATABASE_URL: '', SESSION_SECRET: '' };
  const child = spawn(process.execPath, ['mcp-server/server.js'], { env });
  let out = '';
  child.stdout.on('data', (c) => { out += c; });
  child.stdin.end([
    '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"find_lecture","arguments":{"number":5}}}',
    '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_upcoming_events","arguments":{}}}',
    '',
  ].join('\n'));
  await new Promise((r) => child.on('close', r));
  const [lecture, events] = out.trim().split('\n').map((l) => JSON.parse(l));
  assert.match(lecture.result.content[0].text, /^Lecture 5/);
  assert.equal(events.result.isError, true);
  assert.match(events.result.content[0].text, /database is not available: missing DATABASE_URL, SESSION_SECRET/);
});
