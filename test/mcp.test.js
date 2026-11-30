import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { createMcpHandler, serve } from '../mcp-server/server.js';
import { openServices } from '../src/compose.js';
import { DEMO_PASSWORD } from '../src/data/seed.js';
import { eventId, makeServices, startApp } from './helpers.js';

function setup() {
  const services = makeServices();
  const token = (email) => services.auth.signIn({ email, password: DEMO_PASSWORD }).session.token;
  const call = (tok) => {
    const handle = createMcpHandler({ services, token: tok });
    let id = 0;
    return (name, args = {}) => handle({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }).result;
  };
  const rows = (title) => services.db.prepare('SELECT COUNT(*) AS n FROM registrations WHERE event_id = ?').get(eventId(services.db, title)).n;
  return { ...services, token, call, rows };
}

test('AC-12 register_for_event refuses a full event with the same message as the HTTP API, and adds no row', async () => {
  const { auth, db, clubService, call, rows } = setup();
  const { user, session } = auth.signUp({ email: 'hal@example.com', name: 'Hal', password: 'halpass123' });
  clubService.join(user, db.prepare("SELECT id FROM clubs WHERE name = 'Chess Club'").get().id);
  const sim = eventId(db, 'Simultaneous exhibition');
  const result = call(session.token)('register_for_event', { event_id: sim });
  assert.equal(result.isError, true);
  assert.equal(rows('Simultaneous exhibition'), 2);

  const http = await startApp();
  try {
    const client = http.client();
    await client('POST', '/api/auth/signup', { email: 'hal@example.com', name: 'Hal', password: 'halpass123' });
    await client('POST', `/api/clubs/${http.db.prepare("SELECT id FROM clubs WHERE name = 'Chess Club'").get().id}/membership`);
    const res = await client('POST', `/api/events/${sim}/registration`);
    assert.equal(res.status, 409);
    assert.equal(result.content[0].text, res.body.error, 'one rule, one message, two front doors');
    assert.equal(res.body.error, 'This event is full');
  } finally {
    await http.close();
  }
});

test('AC-12 the MCP tools act as the user behind the token, with the same rules as the API', () => {
  const { call, token, db, rows } = setup();
  const bob = call(token('bob@example.com'));
  const alice = call(token('alice@example.com'));
  const blitz = eventId(db, 'Blitz tournament');

  const listed = JSON.parse(bob('list_upcoming_events').content[0].text);
  assert.deepEqual(listed.map((e) => e.title), ['Blitz tournament', 'Simultaneous exhibition']);

  assert.equal(JSON.parse(bob('register_for_event', { event_id: blitz }).content[0].text).message, 'You are registered');
  assert.equal(rows('Blitz tournament'), 2);
  assert.equal(bob('register_for_event', { event_id: blitz }).content[0].text, 'You are already registered for this event');
  assert.equal(JSON.parse(bob('cancel_registration', { event_id: blitz }).content[0].text).event.freePlaces, 15);

  const forbidden = bob('list_event_registrations', { event_id: blitz });
  assert.equal(forbidden.isError, true);
  assert.equal(forbidden.content[0].text, 'Only organizers of Chess Club can see who is registered');
  const who = JSON.parse(alice('list_event_registrations', { event_id: blitz }).content[0].text);
  assert.deepEqual(who.registrations.map((r) => r.email), ['alice@example.com']);

  const hike = bob('register_for_event', { event_id: eventId(db, 'Vitosha day hike') });
  assert.equal(hike.content[0].text, 'Only members of Hiking Club can sign up for its events');
});

test('AC-12 without a valid MCP_TOKEN every project tool answers "sign in" and changes nothing', () => {
  const { call, db, rows } = setup();
  for (const tok of [null, 'forged-token']) {
    const anon = call(tok);
    assert.equal(anon('list_upcoming_events').isError, true);
    const res = anon('register_for_event', { event_id: eventId(db, 'Blitz tournament') });
    assert.equal(res.content[0].text, 'Sign in to sign up for events');
  }
  assert.equal(rows('Blitz tournament'), 1);
});

test('the MCP protocol: handshake, tool list, lecture tool, errors and notifications', () => {
  const services = makeServices();
  const handle = createMcpHandler({ services, token: null });
  const init = handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }).result;
  assert.equal(init.serverInfo.name, 'clubseats');
  assert.ok(init.capabilities.tools);
  assert.equal(handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.deepEqual(handle({ jsonrpc: '2.0', id: 2, method: 'ping' }).result, {});
  const names = handle({ jsonrpc: '2.0', id: 3, method: 'tools/list' }).result.tools.map((t) => t.name);
  assert.deepEqual(names, ['find_lecture', 'list_upcoming_events', 'register_for_event', 'cancel_registration', 'list_event_registrations']);
  const call = (params) => handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params });
  assert.match(call({ name: 'find_lecture', arguments: { number: 2 } }).result.content[0].text, /Agent anatomy and MCP/);
  assert.equal(call({ name: 'find_lecture', arguments: { number: 99 } }).result.isError, true);
  assert.equal(call({ name: 'toString' }).error.code, -32602);
  assert.equal(call({ name: 'list_upcoming_events' }).result.isError, true);
  assert.equal(handle({ jsonrpc: '2.0', id: 5, method: 'nope' }).error.code, -32601);
  assert.equal(handle({ id: 6, method: 'tools/list' }).error.code, -32600);
  assert.equal(handle({ method: 'x' }), null);
  assert.equal(handle(null), null);

  services.eventService.listUpcoming = () => { throw new Error('boom'); };
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal(call({ name: 'list_upcoming_events' }).result.content[0].text, 'Something went wrong on the server. Try again.');
  } finally {
    console.error = original;
  }
});

test('serve() answers line by line on stdout and reports a parse error', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const lines = serve({ services: makeServices(), token: null, input, output });
  const replies = [];
  output.on('data', (chunk) => replies.push(...chunk.toString().trim().split('\n').map((l) => JSON.parse(l))));
  input.write('{"jsonrpc":"2.0","id":1,"method":"ping"}\n\n{not json\n{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  input.end();
  await new Promise((r) => lines.on('close', r));
  assert.deepEqual(replies.map((r) => r.id), [1, null]);
  assert.equal(replies[1].error.code, -32700);
});

test('AC-12 the MCP server process signs in with MCP_TOKEN from the environment', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'clubseats-mcp-'));
  try {
    const env = { ...process.env, DATABASE_PATH: join(dir, 'mcp.db') };
    const services = openServices(env);
    const { session } = services.auth.signIn({ email: 'bob@example.com', password: DEMO_PASSWORD });
    services.db.close();
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'mcp-server/server.js'], { env: { ...env, MCP_TOKEN: session.token } });
    let out = '';
    child.stdout.on('data', (c) => { out += c; });
    child.stdin.end('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_upcoming_events","arguments":{}}}\n');
    await new Promise((r) => child.on('close', r));
    const reply = JSON.parse(out.trim());
    assert.equal(reply.result.isError, undefined);
    assert.ok(JSON.parse(reply.result.content[0].text).some((e) => e.title === 'Blitz tournament'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
