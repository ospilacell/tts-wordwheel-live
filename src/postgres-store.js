import pg from 'pg';

const { Pool, Client } = pg;
const CHANGE_CHANNEL = 'game_state_changed';

/**
 * PostgreSQL-backed singleton state store.
 * Mutations lock the singleton row, serializing writes across server replicas.
 */
export class PostgresStore {
  constructor({
    connectionString = process.env.DATABASE_URL,
    listenerConnectionString = process.env.DATABASE_URL_UNPOOLED || connectionString,
    pool = null,
    listenerClientFactory = null
  } = {}) {
    if (!pool && !connectionString) throw new Error('DATABASE_URL is required for PostgreSQL storage.');
    this.listenerConnectionString = listenerConnectionString;
    this.listenerClientFactory = listenerClientFactory || (() => new Client({
      connectionString: this.listenerConnectionString,
      ssl: this.listenerConnectionString?.includes('sslmode=require') ? { rejectUnauthorized: true } : undefined,
      connectionTimeoutMillis: 10_000
    }));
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

  async seedIfEmpty(state) {
    await this.pool.query(
      `INSERT INTO game_state (singleton_id, state, updated_at)
       VALUES (1, $1::jsonb, NOW())
       ON CONFLICT (singleton_id) DO NOTHING`,
      [JSON.stringify(state)]
    );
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

  async transact(mutator) {
    if (typeof mutator !== 'function') throw new TypeError('A transaction mutator is required.');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        'SELECT state FROM game_state WHERE singleton_id = 1 FOR UPDATE'
      );
      if (!rows[0]) throw new Error('GAME_STATE_MISSING: initialize the singleton state before mutations.');
      const outcome = await mutator(rows[0].state);
      if (!outcome || !Object.prototype.hasOwnProperty.call(outcome, 'state')) {
        throw new Error('GAME_STATE_TRANSACTION_INVALID: mutator must return a state snapshot.');
      }
      await client.query(
        'UPDATE game_state SET state = $1::jsonb, updated_at = NOW() WHERE singleton_id = 1',
        [JSON.stringify(outcome.state)]
      );
      await client.query('SELECT pg_notify($1, $2)', [CHANGE_CHANNEL, 'updated']);
      await client.query('COMMIT');
      return outcome;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Subscribe to committed changes from other replicas. Notifications carry
   * no state payload; subscribers reload the committed row to avoid stale data.
   */
  async subscribe(onChange) {
    if (typeof onChange !== 'function') throw new TypeError('A change callback is required.');
    // LISTEN is session-scoped and cannot be relied on through transaction poolers.
    // Use Enzonic's direct/unpooled URL for this dedicated long-lived connection.
    const client = this.listenerClientFactory();
    await client.connect();
    const onNotification = async message => {
      if (message.channel !== CHANGE_CHANNEL) return;
      try {
        const state = await this.load();
        if (state) await onChange(state);
      } catch (error) {
        console.error('Could not refresh state after PostgreSQL notification:', error.message);
      }
    };
    client.on('notification', onNotification);
    try {
      await client.query(`LISTEN ${CHANGE_CHANNEL}`);
    } catch (error) {
      client.off('notification', onNotification);
      await client.end();
      throw error;
    }
    return async () => {
      client.off('notification', onNotification);
      try { await client.query(`UNLISTEN ${CHANGE_CHANNEL}`); } finally { await client.end(); }
    };
  }

  async close() {
    await this.pool.end();
  }
}
