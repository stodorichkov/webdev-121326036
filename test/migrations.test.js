import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate, openDb } from '../src/data/db.js';
import { makeServices } from './helpers.js';

test('migrations apply to an empty database in order and run only once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'clubseats-'));
  try {
    const path = join(dir, 'test.db');
    const db = openDb(path);
    const names = () => db.prepare('SELECT name FROM schema_migrations ORDER BY name').all().map((r) => r.name);
    assert.deepEqual(names(), ['001_initial.sql', '002_registration_capacity.sql']);
    db.close();
    const again = openDb(path);
    migrate(again);
    assert.equal(again.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get().n, 2);
    again.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a failing migration is rolled back and reported', () => {
  const db = openDb(':memory:');
  db.exec("DELETE FROM schema_migrations WHERE name = '002_registration_capacity.sql'");
  db.exec('DROP INDEX registrations_event');
  db.exec('CREATE TABLE registrations_event (x)'); // the index name is taken by a table, so 002 fails
  assert.throws(() => migrate(db));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM schema_migrations WHERE name = '002_registration_capacity.sql'").get().n, 0);
});

test('AC-20 the database refuses a registration past capacity, even bypassing the service', () => {
  const { db } = makeServices();
  const sim = db.prepare("SELECT id, capacity FROM events WHERE title = 'Simultaneous exhibition'").get();
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM registrations WHERE event_id = ?').get(sim.id).n;
  assert.equal(count(), sim.capacity, 'the seed fills it');
  const carol = Number(db.prepare("INSERT INTO users (email, name) VALUES ('carol@example.com', 'Carol')").run().lastInsertRowid);
  assert.throws(() => db.prepare('INSERT INTO registrations (user_id, event_id) VALUES (?, ?)').run(carol, sim.id), /event_full/);
  assert.equal(count(), sim.capacity);
});
