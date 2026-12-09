import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGameCommand, normalizePlayer } from '../src/comment-adapter.js';
import { GameEngine } from '../src/game-engine.js';

test('adapter reads explicit TTS and wheel commands', () => {
  assert.deepEqual(parseGameCommand('!tts kucing'), { game: 'tts', answer: 'KUCING' });
  assert.deepEqual(parseGameCommand('!wheel bola'), { game: 'wheel', answer: 'BOLA' });
  assert.equal(parseGameCommand('hello kucing'), null);
});
test('player names are normalized safely', () => assert.equal(normalizePlayer('@viewer'), 'viewer'));
test('game engine awards once for a correct answer', () => {
  const game = new GameEngine();
  assert.equal(game.submit('viewer', 'tts', 'KUCING').ok, true);
  assert.equal(game.submit('viewer', 'tts', 'KUCING').ok, false);
  assert.equal(game.snapshot().leaderboard[0].points, 10);
});
test('wheel accepts only configured words', () => {
  const game = new GameEngine();
  assert.equal(game.submit('viewer', 'wheel', 'BOLA').ok, true);
  assert.equal(game.submit('viewer', 'wheel', 'KATA').ok, false);
});

import { createEventDeduplicator } from '../src/comment-adapter.js';

test('provider event IDs are processed only once', () => {
  const isNew = createEventDeduplicator({ limit: 2 });
  assert.equal(isNew('event-1'), true);
  assert.equal(isNew('event-1'), false);
  assert.equal(isNew('event-2'), true);
  assert.equal(isNew('event-3'), true);
  // Oldest ID is evicted when the bounded cache reaches its limit.
  assert.equal(isNew('event-1'), true);
});
