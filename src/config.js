// Reads the environment once, at start-up. A missing required variable stops the process with a
// message naming it; optional ones (Google, Gemini) switch their feature off instead.
const REQUIRED = ['DATABASE_URL', 'SESSION_SECRET'];

export function readConfig(env = process.env) {
  const missing = REQUIRED.filter((name) => !String(env[name] ?? '').trim());
  if (missing.length) throw new Error(`missing ${missing.join(', ')}: see .env.example`);
  return {
    port: Number(env.PORT || 3000),
    databaseUrl: env.DATABASE_URL,
    sessionSecret: env.SESSION_SECRET,
    publicBaseUrl: env.PUBLIC_BASE_URL || '',
    seedDemo: env.SEED_DEMO === 'true',
  };
}
