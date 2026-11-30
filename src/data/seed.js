// Demo data for development. The demo password is public on purpose: it only exists in a local database.
// The caller passes the password hash, so the data layer does not import the service layer.

export const DEMO_PASSWORD = 'password123';

export function seed(db, { passwordHash, now = new Date() }) {
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) return;
  const day = 24 * 60 * 60 * 1000;
  const at = (days) => new Date(now.getTime() + days * day).toISOString();

  const user = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)');
  const alice = Number(user.run('alice@example.com', 'Alice Organizer', passwordHash).lastInsertRowid);
  const bob = Number(user.run('bob@example.com', 'Bob Member', passwordHash).lastInsertRowid);

  const club = db.prepare('INSERT INTO clubs (name) VALUES (?)');
  const chess = Number(club.run('Chess Club').lastInsertRowid);
  const hiking = Number(club.run('Hiking Club').lastInsertRowid);

  const member = db.prepare('INSERT INTO memberships (user_id, club_id, role) VALUES (?, ?, ?)');
  member.run(alice, chess, 'organizer');
  member.run(bob, chess, 'member');
  member.run(alice, hiking, 'member');

  const event = db.prepare('INSERT INTO events (club_id, title, starts_at, place, capacity, description) VALUES (?, ?, ?, ?, ?, ?)');
  const blitz = Number(event.run(chess, 'Blitz tournament', at(3), 'Block 1, room 1201', 16, 'Five-minute games, Swiss system.').lastInsertRowid);
  const sim = Number(event.run(chess, 'Simultaneous exhibition', at(7), 'Library hall', 2, 'One master against everyone.').lastInsertRowid);
  event.run(chess, 'Last month opening lecture', at(-30), 'Block 2, room 2140', 30, 'Already happened.');
  event.run(hiking, 'Vitosha day hike', at(10), 'Meet at Dragalevtsi lift', 12, 'Bring water and good shoes.');

  const reg = db.prepare('INSERT INTO registrations (user_id, event_id) VALUES (?, ?)');
  reg.run(alice, blitz);
  reg.run(alice, sim);
  reg.run(bob, sim);
}
