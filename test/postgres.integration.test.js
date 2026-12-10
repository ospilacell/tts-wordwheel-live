import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresStore } from '../src/postgres-store.js';

const connectionString = process.env.TEST_DATABASE_URL;

test('real PostgreSQL serializes concurrent score updates and survives store restart', {
  skip: !connectionString,
  timeout: 30000
}, async t => {
  const first = new PostgresStore({ connectionString });
  const second = new PostgresStore({ connectionString });
  let restarted;
  let firstClosed = false;
  t.after(async () => {
    if (!firstClosed) await first.close();
    await second.close();
    if (restarted) await restarted.close();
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
  restarted = new PostgresStore({ connectionString });
  assert.equal((await restarted.load()).scores.Alice, 24);
  assert.equal((await restarted.load()).concurrentWrites, 24);
});
