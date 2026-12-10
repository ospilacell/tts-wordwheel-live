import test from 'node:test';
import assert from 'node:assert/strict';
import { GameEngine } from '../src/game-engine.js';

test('reset clears only the selected in-memory demo engine', () => {
  const live = new GameEngine({ loadFromFile: false, persistToFile: false });
  const demo = new GameEngine({ loadFromFile: false, persistToFile: false });

  assert.equal(demo.submit('Pemain Demo', 'tts', 'KUCING').ok, true);
  assert.equal(demo.submit('Pemain Demo', 'wheel', 'BOLA').ok, true);
  assert.equal(live.snapshot().leaderboard.length, 0);
  assert.equal(live.snapshot().activity.length, 0);

  demo.reset();

  const reset = demo.snapshot();
  assert.equal(reset.activeGame, 'tts');
  assert.equal(reset.leaderboard.length, 0);
  assert.equal(reset.activity.length, 0);
  assert.ok(reset.tts.every(question => question.solved === false));
  assert.ok(reset.wheel.answers.every(answer => answer.solved === false));

  // Resetting demo must not mutate the separate LIVE engine.
  assert.equal(live.snapshot().leaderboard.length, 0);
  assert.equal(live.snapshot().activity.length, 0);
});
