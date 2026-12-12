import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [crosswordText, dictionaryText, page] = await Promise.all([
  readFile(new URL('../docs/indonesian-crossword-bank-seed.json', import.meta.url), 'utf8'),
  readFile(new URL('../docs/indonesian-wordwheel-dictionary-seed.json', import.meta.url), 'utf8'),
  readFile(new URL('../public/local-game-prototype.html', import.meta.url), 'utf8')
]);
const crossword = JSON.parse(crosswordText);
const dictionary = JSON.parse(dictionaryText);

test('Indonesian crossword seed has unique, complete clue records', () => {
  assert.equal(crossword.language, 'id');
  assert.ok(crossword.entries.length >= 30);
  const ids = new Set();
  for (const entry of crossword.entries) {
    assert.ok(entry.id && !ids.has(entry.id), 'clue IDs must be unique');
    ids.add(entry.id);
    assert.match(entry.answer, /^[A-Z]{3,}$/);
    assert.ok(entry.clue.trim().length > 8);
    assert.equal(entry.answer.length, entry.answer.length);
  }
});

test('Indonesian Word Wheel seed has unique playable words', () => {
  assert.equal(dictionary.language, 'id');
  assert.ok(dictionary.words.length >= 100);
  const words = dictionary.words.map(item => item.word);
  assert.equal(new Set(words).size, words.length);
  for (const item of dictionary.words) {
    assert.match(item.word, /^[A-Z]{3,9}$/);
    assert.equal(item.letters, item.word.length);
  }
});

test('prototype loads project-owned banks and keeps demo score local', () => {
  assert.match(page, /indonesian-crossword-bank-seed\.json/);
  assert.match(page, /indonesian-wordwheel-dictionary-seed\.json/);
  assert.match(page, /answeredClues\.has/);
  assert.match(page, /belum dikirim ke PostgreSQL/i);
});
