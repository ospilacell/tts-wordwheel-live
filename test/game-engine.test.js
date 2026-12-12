import test from 'node:test';
import assert from 'node:assert/strict';
import { GameEngine } from '../src/game-engine.js';

test('LIVE game engine loads the Indonesian TTS bank, not the old three-question demo', () => {
  const game = new GameEngine({ loadFromFile: false, persistToFile: false });
  const snapshot = game.snapshot();
  assert.ok(snapshot.tts.length >= 30);
  assert.ok(snapshot.tts.some(question => question.id === 'id-general-001' && question.answer === 'BUMI'));
  assert.ok(snapshot.tts.every(question => question.length === question.answer.length));
});

test('LIVE Word Wheel accepts dictionary words constructible from the displayed letters', () => {
  const game = new GameEngine({ loadFromFile: false, persistToFile: false });
  const snapshot = game.snapshot();
  assert.ok(snapshot.wheel.answers.length >= 1);
  assert.ok(snapshot.wheel.answers.some(answer => answer.word === 'PUTIH'));
  assert.ok(snapshot.wheel.answers.length >= 8);
  assert.deepEqual(snapshot.wheel.letters, ['U', 'A', 'T', 'R', 'H', 'I', 'P', 'C']);
});

test('bank-backed TTS answers award points once and reject duplicate solves', () => {
  const game = new GameEngine({ loadFromFile: false, persistToFile: false });
  const first = game.submit('PemainA', 'tts', 'BUMI');
  assert.equal(first.ok, true);
  assert.equal(first.points, 10);
  const duplicate = game.submit('PemainA', 'tts', 'BUMI');
  assert.equal(duplicate.ok, false);
  assert.equal(game.snapshot().leaderboard[0].points, 10);
});

test('Word Wheel scoring accepts a valid bank word and rejects unknown words', () => {
  const game = new GameEngine({ loadFromFile: false, persistToFile: false });
  assert.equal(game.submit('PemainB', 'wheel', 'PUTIH').ok, true);
  assert.equal(game.submit('PemainC', 'wheel', 'KATAACAK').ok, false);
  assert.equal(game.snapshot().leaderboard[0].player, 'PemainB');
});
