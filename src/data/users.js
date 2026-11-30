// Data access for users and sessions. Only this layer writes SQL.

export function createUserRepo(db) {
  return {
    findByEmail(email) {
      return db.prepare('SELECT id, email, name, password_hash FROM users WHERE email = ?').get(email) ?? null;
    },
    findById(id) {
      return db.prepare('SELECT id, email, name FROM users WHERE id = ?').get(id) ?? null;
    },
    insert({ email, name, passwordHash }) {
      const r = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)').run(email, name, passwordHash);
      return Number(r.lastInsertRowid);
    },
    findIdentity(provider, subject) {
      return db.prepare('SELECT user_id AS userId FROM identities WHERE provider = ? AND subject = ?').get(provider, subject) ?? null;
    },
    insertIdentity({ userId, provider, subject }) {
      db.prepare('INSERT INTO identities (user_id, provider, subject) VALUES (?, ?, ?)').run(userId, provider, subject);
    },
    insertSession({ tokenHash, userId, expiresAt }) {
      db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(tokenHash, userId, expiresAt);
    },
    findSession(tokenHash) {
      return db.prepare('SELECT user_id AS userId, expires_at AS expiresAt FROM sessions WHERE token_hash = ?').get(tokenHash) ?? null;
    },
    deleteSession(tokenHash) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    },
  };
}
