// The only place that opens the database and runs SQL migrations.
// PostgreSQL through `pg` (Neon in production). Tests pass an in-process PGlite through the same interface.
import pg from 'pg';
import { readdirSync, readFileSync } from 'node:fs';

const MIGRATIONS = new URL('./migrations/pg/', import.meta.url);

/**
 * The small interface the repositories use: query → rows, one → first row or null,
 * run → affected rows, exec → a multi-statement script, transaction(fn), ping, close.
 */
export function fromPool(pool) {
  const over = (client) => ({
    async query(sql, params = []) {
      return (await client.query(sql, params)).rows;
    },
    async one(sql, params = []) {
      return (await client.query(sql, params)).rows[0] ?? null;
    },
    async run(sql, params = []) {
      return (await client.query(sql, params)).rowCount;
    },
    async exec(sql) {
      await client.query(sql);
    },
  });
  return {
    ...over(pool),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(over(client));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async ping() {
      await pool.query('SELECT 1');
    },
    close: () => pool.end(),
  };
}

/** applies every numbered .sql file in migrations/pg/ that has not run yet, each in its own transaction */
export async function migrate(db) {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const done = new Set((await db.query('SELECT name FROM schema_migrations')).map((r) => r.name));
  const files = readdirSync(MIGRATIONS).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();
  for (const file of files.filter((f) => !done.has(f))) {
    await db.transaction(async (tx) => {
      await tx.exec(readFileSync(new URL(file, MIGRATIONS), 'utf8'));
      await tx.run('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
    });
  }
}

/** a pool on DATABASE_URL (Neon needs sslmode=require in the URL); a pool error is logged, never fatal */
export function connect(url) {
  // no query may hang a request forever, even on a connection the database stopped answering
  const pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 5000, query_timeout: 10000 });
  pool.on('error', (err) => console.error('database pool error:', err.message));
  return fromPool(pool);
}

/** timestamps leave the data layer as ISO strings, so the services compare and print one format */
export const iso = (value) => (value instanceof Date ? value.toISOString() : value);
