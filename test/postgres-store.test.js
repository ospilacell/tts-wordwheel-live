import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PostgresStore } from '../src/postgres-store.js';

function fakePool() {
  const calls = [];
  let state = null;
  return {
    calls,
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql.includes('SELECT state')) return { rows: state === null ? [] : [{ state }] };
      if (sql.includes('INSERT INTO game_state')) {
        if (sql.includes('DO NOTHING')) {
          if (state === null) state = JSON.parse(values[0]);
        } else state = JSON.parse(values[0]);
        return { rows: [] };
      }
      if (sql.includes('UPDATE game_state')) state = JSON.parse(values[0]);
      return { rows: [] };
    },
    async connect() {
      const client = new EventEmitter();
      client.query = async (sql, values = []) => {
        calls.push({ sql, values });
        if (sql.includes('SELECT state')) return { rows: state === null ? [] : [{ state }] };
        if (sql.includes('UPDATE game_state')) state = JSON.parse(values[0]);
        return { rows: [] };
      };
      client.release = () => calls.push({ sql: 'RELEASE', values: [] });
      return client;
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

test('seedIfEmpty does not overwrite a snapshot already written by another replica', async () => {
  const pool = fakePool();
  const store = new PostgresStore({ pool });
  const original = { version: 1, scores: { Alice: 10 }, ttsSolved: ['tts-1'] };
  await store.seedIfEmpty(original);
  await store.seedIfEmpty({ version: 1, scores: {}, ttsSolved: [] });
  assert.deepEqual(await store.load(), original);
});

test('transact locks the singleton row and commits the returned state', async () => {
  const pool = fakePool();
  const store = new PostgresStore({ pool });
  const initial = { version: 1, scores: { Alice: 10 } };
  await store.seedIfEmpty(initial);
  const outcome = await store.transact(async current => ({
    state: { ...current, scores: { ...current.scores, Bob: 20 } },
    result: 'saved'
  }));
  assert.equal(outcome.result, 'saved');
  assert.deepEqual(await store.load(), { version: 1, scores: { Alice: 10, Bob: 20 } });
  const transactionSql = pool.calls.map(call => call.sql);
  assert.ok(transactionSql.includes('BEGIN'));
  assert.ok(transactionSql.includes('SELECT state FROM game_state WHERE singleton_id = 1 FOR UPDATE'));
  assert.ok(transactionSql.includes('SELECT pg_notify($1, $2)'));
  assert.ok(transactionSql.includes('COMMIT'));
  assert.ok(transactionSql.includes('RELEASE'));
});

test('transact rolls back when its mutator fails', async () => {
  const pool = fakePool();
  const store = new PostgresStore({ pool });
  const initial = { version: 1, scores: { Alice: 10 } };
  await store.seedIfEmpty(initial);
  await assert.rejects(
    store.transact(async () => { throw new Error('simulated database mutation failure'); }),
    /simulated database mutation failure/
  );
  assert.deepEqual(await store.load(), initial);
  assert.ok(pool.calls.some(call => call.sql === 'ROLLBACK'));
});

test('subscribe uses a dedicated direct client for LISTEN and releases it', async () => {
  const pool = fakePool();
  const listenerCalls = [];
  const listenerClient = new EventEmitter();
  listenerClient.connect = async () => listenerCalls.push('CONNECT');
  listenerClient.query = async sql => listenerCalls.push(sql);
  listenerClient.end = async () => listenerCalls.push('END');
  const store = new PostgresStore({
    pool,
    listenerClientFactory: () => listenerClient
  });
  const state = { version: 1, scores: { Alice: 10 } };
  await store.seedIfEmpty(state);
  let received = null;
  const unsubscribe = await store.subscribe(async next => { received = next; });
  assert.ok(listenerCalls.includes('CONNECT'));
  assert.ok(listenerCalls.includes('LISTEN game_state_changed'));
  assert.equal(pool.calls.some(call => call.sql === 'LISTEN game_state_changed'), false);
  await unsubscribe();
  assert.ok(listenerCalls.includes('UNLISTEN game_state_changed'));
  assert.ok(listenerCalls.includes('END'));
  assert.equal(received, null);
});
