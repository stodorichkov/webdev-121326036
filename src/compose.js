// Wiring: data access → services. The HTTP server, the MCP server and the tests all build the app here,
// so both front doors get exactly the same rules.
import { openDb } from './data/db.js';
import { DEMO_PASSWORD, seed } from './data/seed.js';
import { createUserRepo } from './data/users.js';
import { createEventRepo } from './data/events.js';
import { createRegistrationRepo } from './data/registrations.js';
import { createAuthService, hashPassword } from './services/auth.js';
import { createEventService } from './services/events.js';
import { createRegistrationService } from './services/registrations.js';
import { createClubService } from './services/clubs.js';
import { createSuggestionService } from './services/suggestions.js';
import { geminiFromEnv } from './providers/gemini.js';
import { googleFromEnv } from './providers/google.js';

/** every service over one database; tests fix `now` and pass fake providers */
export function composeServices(db, { now, model = null, modelTimeoutMs, google = null } = {}) {
  const users = createUserRepo(db);
  const events = createEventRepo(db);
  return {
    db,
    users,
    auth: createAuthService({ users, now, google }),
    eventService: createEventService({ events, now }),
    registrationService: createRegistrationService({ registrations: createRegistrationRepo(db), now }),
    clubService: createClubService({ events }),
    suggestionService: createSuggestionService({ events, model, now, timeoutMs: modelTimeoutMs }),
  };
}

/** the database at DATABASE_PATH, migrated and seeded, with its services */
export function openServices(env = process.env) {
  const db = openDb(env.DATABASE_PATH ?? 'clubseats.db');
  seed(db, { passwordHash: hashPassword(DEMO_PASSWORD) });
  return composeServices(db, { model: geminiFromEnv(env), google: googleFromEnv(env) });
}
