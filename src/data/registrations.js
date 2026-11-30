// Data access for registrations. Only this layer writes SQL.
import { iso } from './db.js';

export function createRegistrationRepo(db) {
  return {
    /** one event with what the rules need: start, capacity, places taken, and whether/how the user belongs to it */
    async findEventFor(eventId, userId) {
      const row = await db.one(
        `SELECT e.id, e.title, e.starts_at AS "startsAt", e.capacity, c.id AS "clubId", c.name AS "clubName",
                (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id)::int AS taken,
                EXISTS (SELECT 1 FROM registrations r WHERE r.event_id = e.id AND r.user_id = $2) AS registered,
                (SELECT m.role FROM memberships m WHERE m.club_id = e.club_id AND m.user_id = $2) AS role
           FROM events e
           JOIN clubs c ON c.id = e.club_id
          WHERE e.id = $1`,
        [eventId, userId],
      );
      return row && { ...row, startsAt: iso(row.startsAt) };
    },

    /** 'ok', or why the database refused: 'full' (capacity trigger) or 'duplicate' (primary key) */
    async insert(userId, eventId) {
      try {
        await db.run('INSERT INTO registrations (user_id, event_id) VALUES ($1, $2)', [userId, eventId]);
        return 'ok';
      } catch (err) {
        if (/event_full/.test(err.message)) return 'full';
        if (err.code === '23505') return 'duplicate';
        throw err;
      }
    },

    /** who is registered for an event, in sign-up order */
    async listForEvent(eventId) {
      const rows = await db.query(
        `SELECT u.name, u.email, r.created_at AS "registeredAt"
           FROM registrations r
           JOIN users u ON u.id = r.user_id
          WHERE r.event_id = $1
          ORDER BY r.created_at, u.id`,
        [eventId],
      );
      return rows.map((r) => ({ ...r, registeredAt: iso(r.registeredAt) }));
    },

    /** true when a row was deleted */
    async delete(userId, eventId) {
      return (await db.run('DELETE FROM registrations WHERE user_id = $1 AND event_id = $2', [userId, eventId])) > 0;
    },
  };
}
