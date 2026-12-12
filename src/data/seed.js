// Demo data. The caller passes the password hash, so the data layer does not import the service layer.
// The running app seeds with DEMO_PASSWORD from the environment (src/config.js); this public one is
// only for the tests' in-process databases.

export const DEMO_PASSWORD = 'password123';

export async function seed(db, { passwordHash, now = new Date() }) {
  if ((await db.one('SELECT COUNT(*)::int AS n FROM users')).n > 0) return;
  const day = 24 * 60 * 60 * 1000;
  const at = (days) => new Date(now.getTime() + days * day).toISOString();
  const id = async (sql, params) => (await db.one(`${sql} RETURNING id`, params)).id;

  const user = 'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)';
  const alice = await id(user, ['alice@example.com', 'Alice Organizer', passwordHash]);
  const bob = await id(user, ['bob@example.com', 'Bob Member', passwordHash]);

  const chess = await id('INSERT INTO clubs (name) VALUES ($1)', ['Chess Club']);
  const hiking = await id('INSERT INTO clubs (name) VALUES ($1)', ['Hiking Club']);

  const member = 'INSERT INTO memberships (user_id, club_id, role) VALUES ($1, $2, $3)';
  await db.run(member, [alice, chess, 'organizer']);
  await db.run(member, [bob, chess, 'member']);
  await db.run(member, [alice, hiking, 'member']);

  const event = 'INSERT INTO events (club_id, title, starts_at, place, capacity, description) VALUES ($1, $2, $3, $4, $5, $6)';
  const blitz = await id(event, [chess, 'Blitz tournament', at(3), 'Block 1, room 1201', 16, 'Five-minute games, Swiss system.']);
  const sim = await id(event, [chess, 'Simultaneous exhibition', at(7), 'Library hall', 2, 'One master against everyone.']);
  await db.run(event, [chess, 'Last month opening lecture', at(-30), 'Block 2, room 2140', 30, 'Already happened.']);
  await db.run(event, [hiking, 'Vitosha day hike', at(10), 'Meet at Dragalevtsi lift', 12, 'Bring water and good shoes.']);

  const reg = 'INSERT INTO registrations (user_id, event_id) VALUES ($1, $2)';
  await db.run(reg, [alice, blitz]);
  await db.run(reg, [alice, sim]);
  await db.run(reg, [bob, sim]);
}
