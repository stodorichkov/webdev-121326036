import { after, afterEach, beforeEach } from 'node:test';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { migrate } from '../src/data/db.js';
import { DEMO_PASSWORD, seed } from '../src/data/seed.js';
import { hashPassword } from '../src/services/auth.js';
import { composeServices } from '../src/compose.js';
import { createApp } from '../src/http/app.js';

export const NOW = new Date('2026-11-01T12:00:00Z');
export const SECRET = 'test-session-secret';
const DEMO_HASH = hashPassword(DEMO_PASSWORD);

/** the same interface as fromPool() in src/data/db.js, over an in-process PGlite (real PostgreSQL, no server) */
export function fromPglite(pg) {
  const over = (c) => ({
    query: async (sql, params = []) => (await c.query(sql, params)).rows,
    one: async (sql, params = []) => (await c.query(sql, params)).rows[0] ?? null,
    run: async (sql, params = []) => (await c.query(sql, params)).affectedRows ?? 0,
    exec: async (sql) => {
      await c.exec(sql);
    },
  });
  return {
    ...over(pg),
    transaction: (fn) => pg.transaction((tx) => fn(over(tx))),
    ping: async () => {
      await pg.query('SELECT 1');
    },
    close: () => pg.close(),
  };
}

// One migrated and seeded database per test file; every test gets its own clone of it.
const opened = [];
let template;
const templateDb = () => {
  template ??= (async () => {
    const pg = new PGlite();
    const db = fromPglite(pg);
    await migrate(db);
    await seed(db, { passwordHash: DEMO_HASH, now: NOW });
    return pg;
  })();
  return template;
};

/** an empty, migrated database (no seed) */
export async function emptyDb() {
  const pg = new PGlite();
  opened.push(pg);
  return fromPglite(pg);
}

export async function testDb() {
  const pg = await (await templateDb()).clone();
  opened.push(pg);
  return fromPglite(pg);
}

// Each PGlite holds its own WASM memory, and a dozen open ones can exhaust the process, so the
// databases a test opens are closed when it ends; those opened in a before() hook live until after().
let mark = null;
beforeEach(() => {
  mark = opened.length;
});
afterEach(async () => {
  for (const pg of opened.splice(mark)) await pg.close();
  mark = null;
});

after(async () => {
  for (const pg of opened) await pg.close();
  if (template) await (await template).close();
});

export async function makeServices({ now = () => NOW, ...providers } = {}) {
  return composeServices(await testDb(), { sessionSecret: SECRET, now, ...providers });
}

/** id of a seeded event by its title */
export const eventId = async (db, title) => (await db.one('SELECT id FROM events WHERE title = $1', [title])).id;
export const clubId = async (db, name) => (await db.one('SELECT id FROM clubs WHERE name = $1', [name])).id;
export const count = async (db, sql, params = []) => (await db.one(sql, params)).n;

/** a running server on a random port, plus a tiny client that keeps the session cookie */
export async function startApp({ appOptions = {}, ...options } = {}) {
  const services = await makeServices(options);
  const handler = createApp({ ...services, ...appOptions, publicDir: fileURLToPath(new URL('../public/', import.meta.url)) });
  const server = createServer(handler);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const client = () => {
    let cookie = '';
    return async (method, path, body, extraHeaders = {}) => {
      const res = await fetch(base + path, {
        method,
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}), ...extraHeaders },
        body: typeof body === 'string' ? body : body === undefined ? undefined : JSON.stringify(body),
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const text = await res.text();
      return { status: res.status, headers: res.headers, body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text, cookie };
    };
  };

  return { ...services, base, client, close: () => new Promise((r) => server.close(r)) };
}
