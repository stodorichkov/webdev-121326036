// Sign in with Google (OAuth 2.0 authorization-code flow). Talks to Google and knows no rules:
// which account a Google identity belongs to is decided in src/services/auth.js.
const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';

export function createGoogleClient({ clientId, clientSecret, redirectUri, fetch = globalThis.fetch, timeoutMs = 8000 }) {
  return {
    authUrl(state) {
      const query = new URLSearchParams({
        client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account',
      });
      return `${AUTH}?${query}`;
    },

    /** the code from the callback → { subject, email, emailVerified, name } */
    async profile(code) {
      const token = await fetch(TOKEN, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!token.ok) throw new Error(`Google token endpoint answered ${token.status}`);
      const { access_token: accessToken } = await token.json();
      const info = await fetch(USERINFO, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(timeoutMs) });
      if (!info.ok) throw new Error(`Google userinfo answered ${info.status}`);
      const p = await info.json();
      return { subject: p.sub, email: p.email, emailVerified: p.email_verified === true, name: p.name };
    },
  };
}

/** a client when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set, otherwise null */
export function googleFromEnv(env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return null;
  const base = (env.PUBLIC_BASE_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, '');
  return createGoogleClient({ clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, redirectUri: `${base}/api/auth/google/callback` });
}
