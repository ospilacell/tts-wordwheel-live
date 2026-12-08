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
  constructor() {
    this.ttsSolved = new Set();
    this.wheelSolved = new Set();
    this.scores = new Map();
    this.activity = [];
    this.activeGame = 'tts';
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
    return true;
  }

  submit(player, game, answer) {
    if (!['tts', 'wheel'].includes(game)) return { ok: false, reason: 'Game tidak dikenal.' };
    const normalized = String(answer).normalize('NFKC').toLocaleUpperCase('id-ID');
    let correct = false;
    if (game === 'tts') {
      const question = TTS.find(q => q.answer === normalized);
      if (!question) return { ok: false, reason: 'Jawaban belum cocok.' };
      if (this.ttsSolved.has(question.id)) return { ok: false, reason: 'Soal ini sudah terjawab.' };
      this.ttsSolved.add(question.id);
      correct = true;
    } else {
      if (!WHEEL.answers.includes(normalized)) return { ok: false, reason: 'Kata belum cocok.' };
      if (this.wheelSolved.has(normalized)) return { ok: false, reason: 'Kata ini sudah ditemukan.' };
      this.wheelSolved.add(normalized);
      correct = true;
    }
    if (correct) {
      this.scores.set(player, (this.scores.get(player) || 0) + 10);
      this.activity.unshift({ player, game, answer: normalized, points: 10, at: Date.now() });
      this.activity = this.activity.slice(0, 30);
      return { ok: true, reason: 'Benar! +10 poin.', player, game, answer: normalized, points: 10 };
    }
    return { ok: false, reason: 'Jawaban belum cocok.' };
  }
}
