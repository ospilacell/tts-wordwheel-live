import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { parseGameCommand, normalizePlayer, extractTikTokChat, createEventDeduplicator, isAdminTokenValid } from '../src/comment-adapter.js';
import { GameEngine } from '../src/game-engine.js';

function temporaryStateFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wordwheel-test-'));
  return { dir, file: path.join(dir, 'state.json'), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

function replaceStateDirectoryWithFile(tmp) {
  fs.unlinkSync(tmp.file);
  fs.rmdirSync(tmp.dir);
  fs.writeFileSync(tmp.dir, 'x');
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
test('modern TikTok chat payload is normalized from content and nested user fields', () => {
  assert.deepEqual(extractTikTokChat({
    id: 'chat-123',
    content: '!tts kucing',
    user: { displayId: 'viewer_one', nickname: 'Viewer One' }
  }), {
    username: 'viewer_one',
    comment: '!tts kucing',
    eventId: 'chat-123'
  });
});

test('TikTok chat normalization keeps compatibility with older comment payloads', () => {
  assert.deepEqual(extractTikTokChat({
    msgId: 'legacy-123',
    comment: '!wheel bola',
    user: { uniqueId: 'viewer_two' }
  }), {
    username: 'viewer_two',
    comment: '!wheel bola',
    eventId: 'legacy-123'
  });
});

test('a modern TikTok chat answer reaches the game engine and awards the leaderboard score', () => {
  const tmp = temporaryStateFile();
  try {
    const game = new GameEngine({ stateFile: tmp.file });
    const chat = extractTikTokChat({
      id: 'live-answer-1',
      content: '!tts kucing',
      user: { displayId: 'live_viewer' }
    });
    const command = parseGameCommand(chat.comment);
    assert.equal(command.game, 'tts');
    assert.equal(game.submit(normalizePlayer(chat.username), command.game, command.answer).ok, true);
    assert.deepEqual(game.snapshot().leaderboard[0], { player: 'live_viewer', points: 10 });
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

test('failed persistence does not award points or mark an answer solved', () => {
  const tmp = temporaryStateFile();
  try {
    const game = new GameEngine({ stateFile: tmp.file });
    assert.equal(game.setActiveGame('wheel'), true);
    assert.equal(game.setActiveGame('tts'), true);
    replaceStateDirectoryWithFile(tmp);
    const result = game.submit('viewer', 'tts', 'KUCING');
    assert.equal(result.ok, false);
    assert.match(result.reason, /tidak dapat disimpan/i);
    assert.equal(game.snapshot().leaderboard.length, 0);
    assert.equal(game.snapshot().tts.find(q => q.answer === 'KUCING').solved, false);
  } finally { tmp.cleanup(); }
});

test('failed active-game persistence restores the previous selection', () => {
  const tmp = temporaryStateFile();
  try {
    const game = new GameEngine({ stateFile: tmp.file });
    assert.equal(game.setActiveGame('wheel'), true);
    assert.equal(game.setActiveGame('tts'), true);
    replaceStateDirectoryWithFile(tmp);
    assert.equal(game.snapshot().activeGame, 'tts');
    assert.equal(game.setActiveGame('wheel'), false);
    assert.equal(game.snapshot().activeGame, 'tts');
  } finally { tmp.cleanup(); }
});

test('unreadable existing state fails closed instead of silently resetting progress', () => {
  const tmp = temporaryStateFile();
  try {
    const corrupt = '{ invalid json';
    fs.writeFileSync(tmp.file, corrupt);
    assert.throws(() => new GameEngine({ stateFile: tmp.file }), /GAME_STATE_LOAD_FAILED/);
    assert.equal(fs.readFileSync(tmp.file, 'utf8'), corrupt);
  } finally { tmp.cleanup(); }
});

test('game state can be exported and restored without losing scores or solved answers', () => {
  const tmp = temporaryStateFile();
  try {
    const first = new GameEngine({ stateFile: tmp.file });
    assert.equal(first.submit('Alice', 'tts', 'KUCING').ok, true);
    first.setActiveGame('wheel');
    const saved = first.exportState();
    const restarted = new GameEngine({ stateFile: path.join(tmp.dir, 'restored.json') });
    restarted.restoreState(saved);
    assert.equal(restarted.snapshot().leaderboard[0].points, 10);
    assert.equal(restarted.snapshot().tts.find(q => q.id === 'tts-1').solved, true);
    assert.equal(restarted.snapshot().activeGame, 'wheel');
  } finally { tmp.cleanup(); }
});

test('database-backed engine can recover without reading or writing the local JSON file', () => {
  const tmp = temporaryStateFile();
  try {
    const corrupt = '{ old local state is unreadable';
    fs.writeFileSync(tmp.file, corrupt);
    const game = new GameEngine({ stateFile: tmp.file, loadFromFile: false, persistToFile: false });
    assert.equal(game.submit('viewer', 'tts', 'KUCING').ok, true);
    assert.equal(game.snapshot().leaderboard[0].points, 10);
    assert.equal(fs.readFileSync(tmp.file, 'utf8'), corrupt);
  } finally { tmp.cleanup(); }
});
