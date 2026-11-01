// Sign-up, sign-in, sessions. Knows nothing about HTTP or MCP.
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { ServiceError } from './errors.js';

const SESSION_DAYS = 7;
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

const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export function createAuthService({ users, now = () => new Date() }) {
  function startSession(userId) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now().getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    users.insertSession({ tokenHash: hashToken(token), userId, expiresAt });
    return { token, expiresAt };
  }

  return {
    signUp({ email, name, password }) {
      email = String(email ?? '').trim().toLowerCase();
      name = String(name ?? '').trim();
      password = String(password ?? '');
      if (!EMAIL.test(email)) throw new ServiceError('invalid', 'Enter a valid e-mail address');
      if (!name) throw new ServiceError('invalid', 'Enter your name');
      if (password.length < 8) throw new ServiceError('invalid', 'The password must be at least 8 characters');
      if (users.findByEmail(email)) throw new ServiceError('conflict', 'An account with this e-mail already exists');
      const id = users.insert({ email, name, passwordHash: hashPassword(password) });
      return { user: { id, email, name }, session: startSession(id) };
    },

    signIn({ email, password }) {
      const user = users.findByEmail(String(email ?? '').trim().toLowerCase());
      // same message for unknown e-mail and wrong password, so the form does not reveal who has an account
      if (!user || !verifyPassword(String(password ?? ''), user.password_hash)) {
        throw new ServiceError('unauthenticated', 'Wrong e-mail or password');
      }
      return { user: { id: user.id, email: user.email, name: user.name }, session: startSession(user.id) };
    },

    /** the user behind a session token, or null when it is missing, unknown or expired */
    userForToken(token) {
      if (!token) return null;
      const session = users.findSession(hashToken(token));
      if (!session) return null;
      if (session.expiresAt <= now().toISOString()) {
        users.deleteSession(hashToken(token));
        return null;
      }
      return users.findById(session.userId);
    },

    signOut(token) {
      if (token) users.deleteSession(hashToken(token));
    },
  };
}
