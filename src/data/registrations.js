// Data access for registrations. Only this layer writes SQL.

export function createRegistrationRepo(db) {
  return {
    /** one event with what the rules need: start, capacity, places taken, and whether/how the user belongs to it */
    findEventFor(eventId, userId) {
      const row = db
        .prepare(
          `SELECT e.id, e.title, e.starts_at AS startsAt, e.capacity, c.id AS clubId, c.name AS clubName,
                  (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id) AS taken,
                  EXISTS (SELECT 1 FROM registrations r WHERE r.event_id = e.id AND r.user_id = ?) AS registered,
                  (SELECT m.role FROM memberships m WHERE m.club_id = e.club_id AND m.user_id = ?) AS role
             FROM events e
             JOIN clubs c ON c.id = e.club_id
            WHERE e.id = ?`,
        )
        .get(userId, userId, eventId);
      return row ? { ...row, registered: Boolean(row.registered), role: row.role ?? null } : null;
    },

    /** 'ok', or why the database refused: 'full' (capacity trigger) or 'duplicate' (primary key) */
    insert(userId, eventId) {
      try {
        db.prepare('INSERT INTO registrations (user_id, event_id) VALUES (?, ?)').run(userId, eventId);
        return 'ok';
      } catch (err) {
        if (/event_full/.test(err.message)) return 'full';
        if (/UNIQUE constraint failed/.test(err.message)) return 'duplicate';
        throw err;
      }
    },

    /** who is registered for an event, in sign-up order */
    listForEvent(eventId) {
      return db
        .prepare(
          `SELECT u.name, u.email, r.created_at AS registeredAt
             FROM registrations r
             JOIN users u ON u.id = r.user_id
            WHERE r.event_id = ?
            ORDER BY r.created_at, r.rowid`,
        )
        .all(eventId);
    },

    /** true when a row was deleted */
    delete(userId, eventId) {
      return db.prepare('DELETE FROM registrations WHERE user_id = ? AND event_id = ?').run(userId, eventId).changes > 0;
    },
  };
}
