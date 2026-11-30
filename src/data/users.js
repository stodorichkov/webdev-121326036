// Data access for users, identities and sessions. Only this layer writes SQL.
import { iso } from './db.js';

export function createUserRepo(db) {
  return {
    findByEmail(email) {
      return db.one('SELECT id, email, name, password_hash FROM users WHERE lower(email) = lower($1)', [email]);
    },
    findById(id) {
      return db.one('SELECT id, email, name FROM users WHERE id = $1', [id]);
    },
    async insert({ email, name, passwordHash }) {
      return (await db.one('INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id', [email, name, passwordHash])).id;
    },
    findIdentity(provider, subject) {
      return db.one('SELECT user_id AS "userId" FROM identities WHERE provider = $1 AND subject = $2', [provider, subject]);
    },
    async insertIdentity({ userId, provider, subject }) {
      await db.run('INSERT INTO identities (user_id, provider, subject) VALUES ($1, $2, $3)', [userId, provider, subject]);
    },
    async insertSession({ tokenHash, userId, expiresAt }) {
      await db.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [tokenHash, userId, expiresAt]);
    },
    async findSession(tokenHash) {
      const row = await db.one('SELECT user_id AS "userId", expires_at AS "expiresAt" FROM sessions WHERE token_hash = $1', [tokenHash]);
      return row && { ...row, expiresAt: iso(row.expiresAt) };
    },
    async deleteSession(tokenHash) {
      await db.run('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
    },
  };
}
