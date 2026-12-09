import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresStore } from '../src/postgres-store.js';

function fakePool() {
  const calls = [];
  let state = null;
  return {
    calls,
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql.includes('SELECT state')) return { rows: state === null ? [] : [{ state }] };
      if (sql.includes('INSERT INTO game_state')) { state = JSON.parse(values[0]); return { rows: [] }; }
      return { rows: [] };
    },
    async end() { calls.push({ sql: 'END', values: [] }); }
  };
}

test('PostgresStore creates schema and saves/loads a durable game snapshot', async () => {
  const pool = fakePool();
  const store = new PostgresStore({ pool });
  await store.initialize();
  assert.match(pool.calls[0].sql, /CREATE TABLE IF NOT EXISTS game_state/);
  const snapshot = {
    version: 1,
    ttsSolved: ['tts-1'],
    wheelSolved: ['BOLA'],
    scores: { Alice: 10 },
    activity: [{ player: 'Alice', points: 10 }],
    activeGame: 'wheel'
  };
  await store.save(snapshot);
  assert.deepEqual(await store.load(), snapshot);
  assert.match(pool.calls[1].sql, /ON CONFLICT \(singleton_id\)/);
  await store.close();
});

test('PostgresStore returns null for an empty database', async () => {
  const store = new PostgresStore({ pool: fakePool() });
  assert.equal(await store.load(), null);
  await store.close();
});

test('PostgresStore requires DATABASE_URL when no pool is injected', () => {
  assert.throws(() => new PostgresStore({ connectionString: '' }), /DATABASE_URL is required/);
});

test('PostgresStore readiness check executes a lightweight database query', async () => {
  const pool = fakePool();
  const store = new PostgresStore({ pool });
  assert.equal(await store.ping(), true);
  assert.equal(pool.calls[0].sql, 'SELECT 1');
  await store.close();
});
