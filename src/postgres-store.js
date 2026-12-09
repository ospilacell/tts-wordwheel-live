import pg from 'pg';

const { Pool } = pg;

/**
 * PostgreSQL-backed singleton state store.
 * The single-row upsert serializes writes across app instances and commits
 * each full engine snapshot atomically.
 */
export class PostgresStore {
  constructor({ connectionString = process.env.DATABASE_URL, pool = null } = {}) {
    if (!pool && !connectionString) throw new Error('DATABASE_URL is required for PostgreSQL storage.');
    this.pool = pool || new Pool({
      connectionString,
      ssl: connectionString?.includes('sslmode=require') ? { rejectUnauthorized: true } : undefined,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000
    });
  }

  async initialize() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS game_state (
        singleton_id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (singleton_id = 1),
        state JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
  }

  async ping() {
    await this.pool.query('SELECT 1');
    return true;
  }

  async load() {
    const { rows } = await this.pool.query(
      'SELECT state FROM game_state WHERE singleton_id = 1'
    );
    return rows[0]?.state ?? null;
  }

  async save(state) {
    await this.pool.query(
      `INSERT INTO game_state (singleton_id, state, updated_at)
       VALUES (1, $1::jsonb, NOW())
       ON CONFLICT (singleton_id)
       DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()`,
      [JSON.stringify(state)]
    );
  }

  async close() {
    await this.pool.end();
  }
}
