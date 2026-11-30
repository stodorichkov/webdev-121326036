import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/data/db.js';
import { DEMO_PASSWORD, seed } from '../src/data/seed.js';
import { hashPassword } from '../src/services/auth.js';
import { composeServices } from '../src/compose.js';
import { createApp } from '../src/http/app.js';

export const NOW = new Date('2026-11-01T12:00:00Z');
const DEMO_HASH = hashPassword(DEMO_PASSWORD);

export function makeServices({ now = () => NOW, ...providers } = {}) {
  const db = openDb(':memory:');
  seed(db, { passwordHash: DEMO_HASH, now: NOW });
  return composeServices(db, { now, ...providers });
}

/** id of a seeded event by its title */
export const eventId = (db, title) => db.prepare('SELECT id FROM events WHERE title = ?').get(title).id;

/** a running server on a random port, plus a tiny client that keeps the session cookie */
export async function startApp(options = {}) {
  const services = makeServices(options);
  const handler = createApp({ ...services, publicDir: fileURLToPath(new URL('../public/', import.meta.url)) });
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
