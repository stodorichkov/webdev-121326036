// Entry point: wires data → services → HTTP and listens.
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { openDb } from './data/db.js';
import { DEMO_PASSWORD, seed } from './data/seed.js';
import { createUserRepo } from './data/users.js';
import { createEventRepo } from './data/events.js';
import { createRegistrationRepo } from './data/registrations.js';
import { createAuthService, hashPassword } from './services/auth.js';
import { createEventService } from './services/events.js';
import { createRegistrationService } from './services/registrations.js';
import { createApp } from './http/app.js';

const port = Number(process.env.PORT ?? 3000);
const dbPath = process.env.DATABASE_PATH ?? 'clubseats.db';
const db = openDb(dbPath);
seed(db, { passwordHash: hashPassword(DEMO_PASSWORD) });

const handler = createApp({
  auth: createAuthService({ users: createUserRepo(db) }),
  eventService: createEventService({ events: createEventRepo(db) }),
  registrationService: createRegistrationService({ registrations: createRegistrationRepo(db) }),
  publicDir: fileURLToPath(new URL('../public/', import.meta.url)),
  secureCookies: (process.env.PUBLIC_BASE_URL ?? '').startsWith('https://'),
});

createServer(handler).listen(port, () => console.log(`ClubSeats listening on http://localhost:${port}`));
