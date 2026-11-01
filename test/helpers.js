import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/data/db.js';
import { seed } from '../src/data/seed.js';
import { createUserRepo } from '../src/data/users.js';
import { createEventRepo } from '../src/data/events.js';
import { createAuthService } from '../src/services/auth.js';
import { createEventService } from '../src/services/events.js';
import { createApp } from '../src/http/app.js';

export const NOW = new Date('2026-11-01T12:00:00Z');

export function makeServices({ now = () => NOW } = {}) {
  const db = openDb(':memory:');
  seed(db, NOW);
  const users = createUserRepo(db);
  return {
    db,
    users,
    auth: createAuthService({ users, now }),
    eventService: createEventService({ events: createEventRepo(db), now }),
  };
}

/** a running server on a random port, plus a tiny client that keeps the session cookie */
export async function startApp() {
  const services = makeServices();
  const handler = createApp({
    auth: services.auth,
    eventService: services.eventService,
    publicDir: fileURLToPath(new URL('../public/', import.meta.url)),
  });
  const server = createServer(handler);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const client = () => {
    let cookie = '';
    return async (method, path, body, extraHeaders = {}) => {
      const res = await fetch(base + path, {
        method,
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
