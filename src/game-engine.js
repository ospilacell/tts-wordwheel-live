import fs from 'node:fs';
import path from 'node:path';

const TTS = [
  { id: 'tts-1', clue: 'Hewan peliharaan yang mengeong', answer: 'KUCING', length: 6 },
  { id: 'tts-2', clue: 'Lawan kata panas', answer: 'DINGIN', length: 6 },
  { id: 'tts-3', clue: 'Alat untuk melihat waktu', answer: 'JAM', length: 3 }
];
const WHEEL = {
  letters: ['B', 'O', 'L', 'A', 'R', 'D', 'J', 'A'],
  answers: ['BOLA', 'RODA', 'LABA', 'BAJA']
};

export class GameEngine {
  constructor({ stateFile = process.env.GAME_STATE_FILE || './data/game-state.json' } = {}) {
    this.stateFile = stateFile;
    this.ttsSolved = new Set();
    this.wheelSolved = new Set();
    this.scores = new Map();
    this.activity = [];
    this.activeGame = 'tts';
    this.load();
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
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) {
        console.error('Could not load game state:', error.message);
      }
    }
  }

  persist() {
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
    this.activeGame = game;
    this.persist();
    return true;
  }

  submit(player, game, answer) {
    if (!['tts', 'wheel'].includes(game)) return { ok: false, reason: 'Game tidak dikenal.' };
    const normalized = String(answer).normalize('NFKC').toLocaleUpperCase('id-ID');
    if (game === 'tts') {
      const question = TTS.find(q => q.answer === normalized);
      if (!question) return { ok: false, reason: 'Jawaban belum cocok.' };
      if (this.ttsSolved.has(question.id)) return { ok: false, reason: 'Soal ini sudah terjawab.' };
      this.ttsSolved.add(question.id);
    } else {
      if (!WHEEL.answers.includes(normalized)) return { ok: false, reason: 'Kata belum cocok.' };
      if (this.wheelSolved.has(normalized)) return { ok: false, reason: 'Kata ini sudah ditemukan.' };
      this.wheelSolved.add(normalized);
    }
    this.scores.set(player, (this.scores.get(player) || 0) + 10);
    this.activity.unshift({ player, game, answer: normalized, points: 10, at: Date.now() });
    this.activity = this.activity.slice(0, 30);
    this.persist();
    return { ok: true, reason: 'Benar! +10 poin.', player, game, answer: normalized, points: 10 };
  }
}
