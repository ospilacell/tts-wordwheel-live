import fs from 'node:fs';
import path from 'node:path';

// The game runtime uses the same Indonesian content files served to the browser
// prototypes. Keep IDs stable so persisted progress remains compatible.
const TTS_BANK_PATH = new URL('../docs/indonesian-crossword-bank-seed.json', import.meta.url);
const WORD_BANK_PATH = new URL('../docs/indonesian-wordwheel-dictionary-seed.json', import.meta.url);
const TTS = JSON.parse(fs.readFileSync(TTS_BANK_PATH, 'utf8')).entries
  .filter(item => item && typeof item.id === 'string' && /^[A-Z]{3,}$/.test(item.answer) && typeof item.clue === 'string')
  .map(item => ({ id: item.id, clue: item.clue, answer: item.answer, length: item.answer.length }));
const WORDS = JSON.parse(fs.readFileSync(WORD_BANK_PATH, 'utf8')).words
  .map(item => item.word)
  .filter(word => /^[A-Z]{3,9}$/.test(word));
function canBuildWord(word, letters) {
  const pool = [...letters];
  for (const letter of word) {
    const index = pool.indexOf(letter);
    if (index < 0) return false;
    pool.splice(index, 1);
  }
  return true;
}
// Keep the initial wheel stable for existing users while allowing every valid
// dictionary word constructible from these letters, not only four hard-coded answers.
const WHEEL = {
  letters: ['U', 'A', 'T', 'R', 'H', 'I', 'P', 'C'],
  answers: [...new Set(WORDS.filter(word => canBuildWord(word, ['U', 'A', 'T', 'R', 'H', 'I', 'P', 'C'])))]
};

export class GameEngine {
  constructor({ stateFile = process.env.GAME_STATE_FILE || './data/game-state.json', loadFromFile = true, persistToFile = true } = {}) {
    this.stateFile = stateFile;
    this.persistToFile = persistToFile;
    this.ttsSolved = new Set();
    this.wheelSolved = new Set();
    this.scores = new Map();
    this.activity = [];
    this.activeGame = 'tts';
    if (loadFromFile) this.load();
  }

  load() {
    try {
      const saved = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      this.ttsSolved = new Set((saved.ttsSolved || []).filter(id => TTS.some(q => q.id === id)));
      this.wheelSolved = new Set((saved.wheelSolved || []).filter(word => WHEEL.answers.includes(word)));
      this.scores = new Map(Object.entries(saved.scores || {}).filter(([name, points]) =>
        typeof name === 'string' && Number.isFinite(points) && points >= 0));
      this.activity = Array.isArray(saved.activity) ? saved.activity.slice(0, 30) : [];
      this.activeGame = ['tts', 'wheel'].includes(saved.activeGame) ? saved.activeGame : 'tts';
    } catch (error) {
      if (error.code === 'ENOENT') return;
      // Never silently start with empty state when an existing save is unreadable.
      // Fail closed so operators can restore/inspect the original file without overwriting it.
      console.error('Could not load game state; refusing to start with empty progress:', error.message);
      throw new Error('GAME_STATE_LOAD_FAILED: existing game state is unreadable.', { cause: error });
    }
  }

  persist() {
    if (!this.persistToFile) return;
    const directory = path.dirname(this.stateFile);
    fs.mkdirSync(directory, { recursive: true });
    const temporary = this.stateFile + '.tmp';
    const state = {
      version: 1,
      ttsSolved: [...this.ttsSolved],
      wheelSolved: [...this.wheelSolved],
      scores: Object.fromEntries(this.scores),
      activity: this.activity.slice(0, 30),
      activeGame: this.activeGame
    };
    fs.writeFileSync(temporary, JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(temporary, this.stateFile);
  }

  exportState() {
    return {
      version: 1,
      ttsSolved: [...this.ttsSolved],
      wheelSolved: [...this.wheelSolved],
      scores: Object.fromEntries(this.scores),
      activity: this.activity.slice(0, 30),
      activeGame: this.activeGame
    };
  }

  restoreState(saved) {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
      throw new Error('GAME_STATE_INVALID: stored game state is not an object.');
    }
    const scores = Object.entries(saved.scores || {});
    if (!scores.every(([name, points]) => typeof name === 'string' && Number.isFinite(points) && points >= 0)) {
      throw new Error('GAME_STATE_INVALID: stored leaderboard contains invalid values.');
    }
    this.ttsSolved = new Set((saved.ttsSolved || []).filter(id => TTS.some(q => q.id === id)));
    this.wheelSolved = new Set((saved.wheelSolved || []).filter(word => WHEEL.answers.includes(word)));
    this.scores = new Map(scores);
    this.activity = Array.isArray(saved.activity) ? saved.activity.slice(0, 30) : [];
    this.activeGame = ['tts', 'wheel'].includes(saved.activeGame) ? saved.activeGame : 'tts';
    this.persist();
  }

  reset() {
    this.ttsSolved.clear();
    this.wheelSolved.clear();
    this.scores.clear();
    this.activity = [];
    this.activeGame = 'tts';
    this.persist();
    return this.snapshot();
  }

  snapshot() {
    return {
      activeGame: this.activeGame,
      tts: TTS.map(q => ({ ...q, solved: this.ttsSolved.has(q.id) })),
      wheel: { letters: WHEEL.letters, answers: WHEEL.answers.map(word => ({ word, solved: this.wheelSolved.has(word) })) },
      leaderboard: [...this.scores.entries()].map(([player, points]) => ({ player, points })).sort((a,b) => b.points-a.points || a.player.localeCompare(b.player)).slice(0, 20),
      activity: this.activity.slice(0, 12)
    };
  }

  setActiveGame(game) {
    if (!['tts', 'wheel'].includes(game)) return false;
    const previous = this.activeGame;
    this.activeGame = game;
    try {
      this.persist();
      return true;
    } catch (error) {
      this.activeGame = previous;
      console.error('Could not persist active game:', error.message);
      return false;
    }
  }

  submit(player, game, answer) {
    if (!['tts', 'wheel'].includes(game)) return { ok: false, reason: 'Game tidak dikenal.' };
    const normalized = String(answer).normalize('NFKC').toLocaleUpperCase('id-ID');
    const solvedSet = game === 'tts' ? this.ttsSolved : this.wheelSolved;
    const validAnswer = game === 'tts'
      ? TTS.some(question => question.answer === normalized)
      : WHEEL.answers.includes(normalized);
    if (!validAnswer) return { ok: false, reason: game === 'tts' ? 'Jawaban belum cocok.' : 'Kata belum cocok.' };
    const solvedId = game === 'tts'
      ? TTS.find(question => question.answer === normalized).id
      : normalized;
    if (solvedSet.has(solvedId)) return { ok: false, reason: game === 'tts' ? 'Soal ini sudah terjawab.' : 'Kata ini sudah ditemukan.' };

    const previousPoints = this.scores.get(player) || 0;
    const previousActivity = this.activity;
    solvedSet.add(solvedId);
    this.scores.set(player, previousPoints + 10);
    this.activity = [{ player, game, answer: normalized, points: 10, at: Date.now() }, ...previousActivity].slice(0, 30);
    try {
      this.persist();
    } catch (error) {
      solvedSet.delete(solvedId);
      if (previousPoints === 0) this.scores.delete(player);
      else this.scores.set(player, previousPoints);
      this.activity = previousActivity;
      console.error('Could not persist game result:', error.message);
      return { ok: false, reason: 'Skor tidak dapat disimpan. Coba lagi nanti.' };
    }
    return { ok: true, reason: 'Benar! +10 poin.', player, game, answer: normalized, points: 10 };
  }
}
