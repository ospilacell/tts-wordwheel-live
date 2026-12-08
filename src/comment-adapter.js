/** Turns a TikTok chat message into a safe, normalized game command. */
export function parseGameCommand(message) {
  const text = String(message ?? '').trim();
  const match = text.match(/^!(tts|wheel)\s+([\p{L}]{2,20})$/iu);
  if (!match) return null;
  return { game: match[1].toLowerCase(), answer: match[2].normalize('NFKC').toLocaleUpperCase('id-ID') };
}

export function normalizePlayer(value) {
  const name = String(value ?? 'Pemain').trim().replace(/^@/, '').slice(0, 32);
  return name || 'Pemain';
}
