// Wiring: data access → services. The HTTP server, the MCP server and the tests all build the app here,
// so both front doors get exactly the same rules.
import { connect, migrate } from './data/db.js';
import { seed } from './data/seed.js';
import { createUserRepo } from './data/users.js';
import { createEventRepo } from './data/events.js';
import { createRegistrationRepo } from './data/registrations.js';
import { createAuthService, hashPassword } from './services/auth.js';
import { createEventService } from './services/events.js';
import { createRegistrationService } from './services/registrations.js';
import { createClubService } from './services/clubs.js';
import { createSuggestionService } from './services/suggestions.js';
import { createHealthService } from './services/health.js';
import { geminiFromEnv } from './providers/gemini.js';
import { googleFromEnv } from './providers/google.js';
import { readConfig } from './config.js';

/** every service over one database; tests fix `now` and pass fake providers */
export function composeServices(db, { sessionSecret, now, model = null, modelTimeoutMs, google = null }) {
  const users = createUserRepo(db);
  const events = createEventRepo(db);
  return {
    db,
    users,
    auth: createAuthService({ users, sessionSecret, now, google }),
    eventService: createEventService({ events, now }),
    registrationService: createRegistrationService({ registrations: createRegistrationRepo(db), now }),
    clubService: createClubService({ events }),
    suggestionService: createSuggestionService({ events, model, now, timeoutMs: modelTimeoutMs }),
    health: createHealthService({ db }),
  };
}

/**
 * The services over DATABASE_URL. Connecting is lazy, so this works while the database is down;
 * prepare() runs the migrations (and the demo seed, with the password from the config, when SEED_DEMO=true) once it answers.
 */
export function openServices(env = process.env) {
  const config = readConfig(env);
  const db = connect(config.databaseUrl);
  const prepare = async () => {
    await migrate(db);
    if (config.seedDemo) await seed(db, { passwordHash: hashPassword(config.demoPassword) });
  };
  return { config, prepare, ...composeServices(db, { sessionSecret: config.sessionSecret, model: geminiFromEnv(env), google: googleFromEnv(env) }) };
}
