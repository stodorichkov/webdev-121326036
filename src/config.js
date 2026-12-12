// Reads the environment once, at start-up. A missing required variable stops the process with a
// message naming it; optional ones (Google, Gemini) switch their feature off instead.
const REQUIRED = ['DATABASE_URL', 'SESSION_SECRET'];

export function readConfig(env = process.env) {
  const missing = REQUIRED.filter((name) => !String(env[name] ?? '').trim());
  if (missing.length) throw new Error(`missing ${missing.join(', ')}: see .env.example`);
  const seedDemo = env.SEED_DEMO === 'true';
  const config = {
    port: Number(env.PORT || 3000),
    databaseUrl: env.DATABASE_URL,
    sessionSecret: env.SESSION_SECRET,
    publicBaseUrl: env.PUBLIC_BASE_URL || '',
    seedDemo,
    // behind Render and Cloudflare: take the client address from CF-Connecting-IP (sign-in limits, REVIEW.md R3)
    ...(env.TRUST_PROXY === 'true' && { trustProxy: true }),
  };
  if (!seedDemo) return config;
  // the demo users get a password the deploy chose, never one printed in the docs (REVIEW.md R2)
  const demoPassword = String(env.DEMO_PASSWORD ?? '');
  if (demoPassword.length < 8 || demoPassword === 'password123') {
    throw new Error('SEED_DEMO=true needs DEMO_PASSWORD: at least 8 characters, not the public password123 (see .env.example)');
  }
  return { ...config, demoPassword };
}
