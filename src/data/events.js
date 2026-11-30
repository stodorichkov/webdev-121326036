// Data access for clubs, memberships and events. Only this layer writes SQL.

export function createEventRepo(db) {
  return {
    /** upcoming events of the clubs the user belongs to, with free places */
    upcomingForUser(userId, nowIso) {
      return db
        .prepare(
          `SELECT e.id, e.title, e.starts_at AS startsAt, e.place, e.capacity, e.description,
                  c.id AS clubId, c.name AS clubName, m.role AS role,
                  e.capacity - (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id) AS freePlaces,
                  EXISTS (SELECT 1 FROM registrations r WHERE r.event_id = e.id AND r.user_id = ?) AS registered
             FROM events e
             JOIN clubs c ON c.id = e.club_id
             JOIN memberships m ON m.club_id = e.club_id AND m.user_id = ?
            WHERE e.starts_at > ?
            ORDER BY e.starts_at, e.id`,
        )
        .all(userId, userId, nowIso)
        .map((row) => ({ ...row, registered: Boolean(row.registered) }));
    },

    /** every club, with the user's role in it or null */
    clubsForUser(userId) {
      return db
        .prepare(
          `SELECT c.id, c.name, m.role
             FROM clubs c
             LEFT JOIN memberships m ON m.club_id = c.id AND m.user_id = ?
            ORDER BY c.name`,
        )
        .all(userId)
        .map((row) => ({ ...row, role: row.role ?? null }));
    },

    findClub(clubId) {
      return db.prepare('SELECT id, name FROM clubs WHERE id = ?').get(clubId) ?? null;
    },

    /** false when the user already belongs to the club */
    insertMembership(userId, clubId) {
      return db.prepare("INSERT OR IGNORE INTO memberships (user_id, club_id, role) VALUES (?, ?, 'member')").run(userId, clubId).changes > 0;
    },
  };
}
