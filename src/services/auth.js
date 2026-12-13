// Sign-up, sign-in, sessions. Knows nothing about HTTP or MCP.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { ServiceError } from './errors.js';
import { createRateLimiter } from './rate-limit.js';

const SESSION_DAYS = 7;
// per client address: 10 failed sign-ins and 10 sign-ups in 15 minutes (REVIEW.md R3)
const ATTEMPTS = { limit: 10, windowMs: 15 * 60 * 1000 };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored ?? '').split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

export function createAuthService({ users, sessionSecret, now = () => new Date(), google = null }) {
  if (!sessionSecret) throw new Error('createAuthService needs a sessionSecret');
  // keyed with SESSION_SECRET: a copy of the sessions table alone cannot be used to forge a cookie
  const hashToken = (token) => createHmac('sha256', sessionSecret).update(token).digest('hex');
  const failedSignIns = createRateLimiter({ ...ATTEMPTS, now });
  const signUps = createRateLimiter({ ...ATTEMPTS, now });

  async function startSession(userId) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now().getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    await users.insertSession({ tokenHash: hashToken(token), userId, expiresAt });
    return { token, expiresAt };
  }

  return {
    /** `client` is the caller's address; every attempt counts, so one address cannot mass-create accounts */
    async signUp({ email, name, password }, { client = '' } = {}) {
      signUps.check(client);
      signUps.record(client);
      email = String(email ?? '').trim().toLowerCase();
      name = String(name ?? '').trim();
      password = String(password ?? '');
      if (!EMAIL.test(email)) throw new ServiceError('invalid', 'Enter a valid e-mail address');
      if (!name) throw new ServiceError('invalid', 'Enter your name');
      if (password.length < 8) throw new ServiceError('invalid', 'The password must be at least 8 characters');
      if (await users.findByEmail(email)) throw new ServiceError('conflict', 'An account with this e-mail already exists');
      const id = await users.insert({ email, name, passwordHash: hashPassword(password) });
      return { user: { id, email, name }, session: await startSession(id) };
    },

    /** `client` is the caller's address; only failed attempts count, and a blocked address is refused even with the right password */
    async signIn({ email, password }, { client = '' } = {}) {
      failedSignIns.check(client);
      const user = await users.findByEmail(String(email ?? '').trim().toLowerCase());
      // same message for unknown e-mail and wrong password, so the form does not reveal who has an account
      if (!user || !verifyPassword(String(password ?? ''), user.password_hash)) {
        failedSignIns.record(client);
        throw new ServiceError('unauthenticated', 'Wrong e-mail or password');
      }
      return { user: { id: user.id, email: user.email, name: user.name }, session: await startSession(user.id) };
    },

    /** the user behind a session token, or null when it is missing, unknown or expired */
    async userForToken(token) {
      if (!token) return null;
      const session = await users.findSession(hashToken(token));
      if (!session) return null;
      if (session.expiresAt <= now().toISOString()) {
        await users.deleteSession(hashToken(token));
        return null;
      }
      return users.findById(session.userId);
    },

    /** whether Sign in with Google is set up, so the sign-in page offers it only then */
    googleAvailable() {
      return google !== null;
    },

    /** where to send the browser to sign in with Google */
    googleSignInUrl(state) {
      if (!google) throw new ServiceError('not_found', 'Sign in with Google is not set up on this server');
      return google.authUrl(state);
    },

    /**
     * AC-11: a Google identity signs in to the account it is linked to; a verified e-mail that matches a local
     * account is linked to that same account; an unverified e-mail is never linked.
     */
    async signInWithGoogle(code) {
      if (!google) throw new ServiceError('not_found', 'Sign in with Google is not set up on this server');
      if (!code) throw new ServiceError('invalid', 'Google did not send a sign-in code. Try again.');
      let profile;
      try {
        profile = await google.profile(String(code));
      } catch {
        throw new ServiceError('unauthenticated', 'Google sign-in failed. Try again.');
      }
      const subject = String(profile?.subject ?? '');
      const email = String(profile?.email ?? '').trim().toLowerCase();
      if (!subject || !EMAIL.test(email)) throw new ServiceError('unauthenticated', 'Google sign-in failed. Try again.');

      const linked = await users.findIdentity('google', subject);
      let userId = linked?.userId;
      if (!userId) {
        if (!profile.emailVerified) {
          throw new ServiceError('forbidden', 'Google has not verified this e-mail address. Sign in with your password first.');
        }
        const existing = await users.findByEmail(email);
        userId = existing ? existing.id : await users.insert({ email, name: String(profile.name ?? '').trim() || email, passwordHash: null });
        await users.insertIdentity({ userId, provider: 'google', subject });
      }
      return { user: await users.findById(userId), session: await startSession(userId) };
    },

    async signOut(token) {
      if (token) await users.deleteSession(hashToken(token));
    },
  };
}
