import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PostgresStore } from '../src/postgres-store.js';

const connectionString = process.env.TEST_DATABASE_URL;

test('real PostgreSQL serializes concurrent score updates and survives store restart', {
  skip: !connectionString,
  timeout: 30000
}, async t => {
  const schema = `wordwheel_${randomUUID().replaceAll('-', '')}`;
  const adminPool = new Pool({ connectionString });
  await adminPool.query(`CREATE SCHEMA ${schema}`);
  const scopedUrl = new URL(connectionString);
  scopedUrl.searchParams.set('options', `-c search_path=${schema}`);
  const isolatedConnectionString = scopedUrl.toString();
  const first = new PostgresStore({ connectionString: isolatedConnectionString });
  const second = new PostgresStore({ connectionString: isolatedConnectionString });
  let restarted;
  let firstClosed = false;
  t.after(async () => {
    if (!firstClosed) await first.close();
    await second.close();
    if (restarted) await restarted.close();
    await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await adminPool.end();
  });

  await first.initialize();
  await first.pool.query('DELETE FROM game_state');
  await first.seedIfEmpty({
    version: 1,
    ttsSolved: [],
    wheelSolved: [],
    scores: { Alice: 0 },
    activity: [],
    activeGame: 'tts',
    concurrentWrites: 0
  });

  const updates = Array.from({ length: 24 }, (_, index) => {
    const store = index % 2 === 0 ? first : second;
    return store.transact(async current => {
      // Keep the transaction open briefly so independent connections contend
      // for the same singleton row lock.
      await new Promise(resolve => setTimeout(resolve, 5));
      const next = {
        ...current,
        scores: { ...current.scores, Alice: current.scores.Alice + 1 },
        concurrentWrites: current.concurrentWrites + 1
      };
      return { state: next, result: next.concurrentWrites };
    });
  });
  await Promise.all(updates);

  const saved = await first.load();
  assert.equal(saved.scores.Alice, 24);
  assert.equal(saved.concurrentWrites, 24);

  await first.close();
  firstClosed = true;
  restarted = new PostgresStore({ connectionString: isolatedConnectionString });
  assert.equal((await restarted.load()).scores.Alice, 24);
  assert.equal((await restarted.load()).concurrentWrites, 24);
});
