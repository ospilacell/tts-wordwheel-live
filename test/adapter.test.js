import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { parseGameCommand, normalizePlayer, createEventDeduplicator, isAdminTokenValid } from '../src/comment-adapter.js';
import { GameEngine } from '../src/game-engine.js';

function temporaryStateFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wordwheel-test-'));
  return { dir, file: path.join(dir, 'state.json'), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('adapter reads explicit TTS and wheel commands', () => {
  assert.deepEqual(parseGameCommand('!tts kucing'), { game: 'tts', answer: 'KUCING' });
  assert.deepEqual(parseGameCommand('!wheel bola'), { game: 'wheel', answer: 'BOLA' });
  assert.equal(parseGameCommand('hello kucing'), null);
});
test('player names are normalized safely', () => assert.equal(normalizePlayer('@viewer'), 'viewer'));
test('game engine awards once for a correct answer', () => {
  const tmp = temporaryStateFile();
  try {
    const game = new GameEngine({ stateFile: tmp.file });
    assert.equal(game.submit('viewer', 'tts', 'KUCING').ok, true);
    assert.equal(game.submit('viewer', 'tts', 'KUCING').ok, false);
    assert.equal(game.snapshot().leaderboard[0].points, 10);
  } finally { tmp.cleanup(); }
});
test('game state and leaderboard survive engine restart', () => {
  const tmp = temporaryStateFile();
  try {
    const first = new GameEngine({ stateFile: tmp.file });
    assert.equal(first.submit('viewer', 'wheel', 'BOLA').ok, true);
    const restarted = new GameEngine({ stateFile: tmp.file });
    assert.equal(restarted.snapshot().leaderboard[0].points, 10);
    assert.equal(restarted.submit('another', 'wheel', 'BOLA').ok, false);
  } finally { tmp.cleanup(); }
});
test('wheel accepts only configured words', () => {
  const tmp = temporaryStateFile();
  try {
    const game = new GameEngine({ stateFile: tmp.file });
    assert.equal(game.submit('viewer', 'wheel', 'BOLA').ok, true);
    assert.equal(game.submit('viewer', 'wheel', 'KATA').ok, false);
  } finally { tmp.cleanup(); }
});
test('provider event IDs are processed only once and cache is bounded', () => {
  const isNew = createEventDeduplicator({ limit: 2 });
  assert.equal(isNew('event-1'), true);
  assert.equal(isNew('event-1'), false);
  assert.equal(isNew('event-2'), true);
  assert.equal(isNew('event-3'), true);
  assert.equal(isNew('event-1'), true);
});

test('admin token validation rejects missing and incorrect tokens', () => {
  assert.equal(isAdminTokenValid('', 'anything'), false);
  assert.equal(isAdminTokenValid('secret-token', undefined), false);
  assert.equal(isAdminTokenValid('secret-token', 'wrong-token'), false);
  assert.equal(isAdminTokenValid('secret-token', 'secret-token'), true);
});
