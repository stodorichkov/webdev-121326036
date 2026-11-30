// Data access for clubs, memberships and events. Only this layer writes SQL.
import { iso } from './db.js';

const asEvent = (row) => row && { ...row, startsAt: iso(row.startsAt) };

export function createEventRepo(db) {
  return {
    /** upcoming events of the clubs the user belongs to, with free places */
    async upcomingForUser(userId, nowIso) {
      const rows = await db.query(
        `SELECT e.id, e.title, e.starts_at AS "startsAt", e.place, e.capacity, e.description,
                c.id AS "clubId", c.name AS "clubName", m.role AS role,
                e.capacity - (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id)::int AS "freePlaces",
                EXISTS (SELECT 1 FROM registrations r WHERE r.event_id = e.id AND r.user_id = $1) AS registered
           FROM events e
           JOIN clubs c ON c.id = e.club_id
           JOIN memberships m ON m.club_id = e.club_id AND m.user_id = $1
          WHERE e.starts_at > $2
          ORDER BY e.starts_at, e.id`,
        [userId, nowIso],
      );
      return rows.map(asEvent);
    },

    /** every club, with the user's role in it or null */
    clubsForUser(userId) {
      return db.query(
        `SELECT c.id, c.name, m.role
           FROM clubs c
           LEFT JOIN memberships m ON m.club_id = c.id AND m.user_id = $1
          ORDER BY c.name`,
        [userId],
      );
    },

    /** the user's role in a club, or null */
    async roleIn(clubId, userId) {
      return (await db.one('SELECT role FROM memberships WHERE club_id = $1 AND user_id = $2', [clubId, userId]))?.role ?? null;
    },

    /** one event with its club and the number of places taken */
    async findEvent(eventId) {
      return asEvent(
        await db.one(
          `SELECT e.id, e.title, e.starts_at AS "startsAt", e.place, e.capacity, e.description,
                  c.id AS "clubId", c.name AS "clubName",
                  (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id)::int AS taken
             FROM events e
             JOIN clubs c ON c.id = e.club_id
            WHERE e.id = $1`,
          [eventId],
        ),
      );
    },

    async insertEvent({ clubId, title, startsAt, place, capacity, description }) {
      const row = await db.one(
        'INSERT INTO events (club_id, title, starts_at, place, capacity, description) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
        [clubId, title, startsAt, place, capacity, description],
      );
      return row.id;
    },

    async updateEvent(eventId, { title, startsAt, place, capacity, description }) {
      await db.run('UPDATE events SET title = $1, starts_at = $2, place = $3, capacity = $4, description = $5 WHERE id = $6',
        [title, startsAt, place, capacity, description, eventId]);
    },

    findClub(clubId) {
      return db.one('SELECT id, name FROM clubs WHERE id = $1', [clubId]);
    },

    /** false when the user already belongs to the club */
    async insertMembership(userId, clubId) {
      return (await db.run("INSERT INTO memberships (user_id, club_id, role) VALUES ($1, $2, 'member') ON CONFLICT DO NOTHING", [userId, clubId])) > 0;
    },
  };
}
