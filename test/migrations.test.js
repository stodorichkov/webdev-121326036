import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromPool, migrate, connect, iso } from '../src/data/db.js';
import { readConfig } from '../src/config.js';
import { createHealthService } from '../src/services/health.js';
import { count, emptyDb, eventId, makeServices } from './helpers.js';

test('migrations apply to an empty PostgreSQL database in order and run only once', async () => {
  const db = await emptyDb();
  await migrate(db);
  const names = async () => (await db.query('SELECT name FROM schema_migrations ORDER BY name')).map((r) => r.name);
  assert.deepEqual(await names(), ['001_initial.sql', '002_registration_capacity.sql']);
  await migrate(db);
  assert.deepEqual(await names(), ['001_initial.sql', '002_registration_capacity.sql']);
});

test('a failing migration is rolled back and reported', async () => {
  const db = await emptyDb();
  await migrate(db);
  await db.run("DELETE FROM schema_migrations WHERE name = '002_registration_capacity.sql'");
  await assert.rejects(migrate(db), /already exists/);
  assert.equal(await count(db, "SELECT COUNT(*)::int AS n FROM schema_migrations WHERE name = '002_registration_capacity.sql'"), 0);
});

test('AC-20 the database refuses a registration past capacity, even bypassing the service', async () => {
  const { db } = await makeServices();
  const sim = await eventId(db, 'Simultaneous exhibition');
  const taken = () => count(db, 'SELECT COUNT(*)::int AS n FROM registrations WHERE event_id = $1', [sim]);
  assert.equal(await taken(), 2, 'the seed fills it');
  const carol = (await db.one("INSERT INTO users (email, name) VALUES ('carol@example.com', 'Carol') RETURNING id")).id;
  await assert.rejects(db.run('INSERT INTO registrations (user_id, event_id) VALUES ($1, $2)', [carol, sim]), /event_full/);
  assert.equal(await taken(), 2);
});

test('fromPool wraps a pg pool: rows, first row, affected rows, transactions that commit or roll back', async () => {
  const log = [];
  const client = { query: async (sql) => (log.push(sql), { rows: [], rowCount: 0 }), release: () => log.push('release') };
  const pool = {
    query: async (sql) => (log.push(sql), { rows: [{ n: 1 }], rowCount: 3 }),
    connect: async () => client,
    end: async () => log.push('end'),
  };
  const db = fromPool(pool);
  assert.deepEqual(await db.query('SELECT 1'), [{ n: 1 }]);
  assert.deepEqual(await db.one('SELECT 1'), { n: 1 });
  assert.equal(await db.run('UPDATE x'), 3);
  await db.exec('SELECT 1; SELECT 2');
  await db.ping();
  assert.equal(await db.transaction(async (tx) => (await tx.one('SELECT 2')) ?? 'none'), 'none');
  await assert.rejects(db.transaction(async () => { throw new Error('stop'); }), /stop/);
  await db.close();
  assert.deepEqual(log.slice(-9), ['SELECT 1', 'BEGIN', 'SELECT 2', 'COMMIT', 'release', 'BEGIN', 'ROLLBACK', 'release', 'end']);
});

test('connect builds a pool without connecting until the first query; iso passes non-dates through', async () => {
  const db = connect('postgres://user:pass@127.0.0.1:1/none');
  await assert.rejects(db.ping());
  await db.close();
  assert.equal(iso('2026-01-01'), '2026-01-01');
  assert.equal(iso(new Date('2026-01-01T00:00:00Z')), '2026-01-01T00:00:00.000Z');
});

test('the start-up check names every missing required variable and treats the optional ones as optional', () => {
  assert.throws(() => readConfig({}), /^Error: missing DATABASE_URL, SESSION_SECRET: see \.env\.example$/);
  assert.throws(() => readConfig({ DATABASE_URL: 'postgres://x', SESSION_SECRET: '  ' }), /missing SESSION_SECRET/);
  const config = readConfig({ DATABASE_URL: 'postgres://x', SESSION_SECRET: 's' });
  assert.deepEqual(config, { port: 3000, databaseUrl: 'postgres://x', sessionSecret: 's', publicBaseUrl: '', seedDemo: false });
  assert.equal(readConfig({ DATABASE_URL: 'd', SESSION_SECRET: 's', PORT: '8080', SEED_DEMO: 'true' }).port, 8080);
});

test('health says ok when the database answers and down when it does not, without the reason', async () => {
  const { health } = await makeServices();
  assert.deepEqual(await health.check(), { status: 'ok', db: 'ok' });
  const original = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.join(' '));
  try {
    const down = createHealthService({ db: { ping: async () => { throw new Error('ECONNREFUSED 10.0.0.1'); } } });
    assert.deepEqual(await down.check(), { status: 'error', db: 'down' });
    const refused = createHealthService({ db: { ping: async () => { throw Object.assign(new AggregateError([], ''), { code: 'ECONNREFUSED' }); } } });
    assert.deepEqual(await refused.check(), { status: 'error', db: 'down' });
    const hung = createHealthService({ db: { ping: () => new Promise(() => {}) }, timeoutMs: 20 });
    assert.deepEqual(await hung.check(), { status: 'error', db: 'down' });
  } finally {
    console.error = original;
  }
  assert.match(logged[0], /ECONNREFUSED 10\.0\.0\.1/, 'the reason goes to the log');
  assert.match(logged[1], /ECONNREFUSED$/, 'a refused connection is logged by its code');
});
