import { timingSafeEqual as cryptoTimingSafeEqual } from 'node:crypto';

/** Turns a TikTok chat message into a safe, normalized game command. */
export function parseGameCommand(message) {
  const text = String(message ?? '').trim();
  const match = text.match(/^!(tts|wheel)\s+([\p{L}]{2,20})$/iu);
  if (!match) return null;
  return { game: match[1].toLowerCase(), answer: match[2].normalize('NFKC').toLocaleUpperCase('id-ID') };
}

/**
 * Normalize the current TikTok LIVE Connector chat payload into the fields
 * consumed by the game pipeline. Keep legacy aliases as compatibility fallbacks.
 */
export function extractTikTokChat(data = {}) {
  return {
    username: data.user?.uniqueId || data.user?.displayId || data.user?.nickname || 'Penonton',
    comment: String(data.content ?? data.comment ?? ''),
    eventId: data.id || data.msgId || data.msg_id || data.eventId || null
  };
}

export function normalizePlayer(value) {
  const name = String(value ?? 'Pemain').trim().replace(/^@/, '').slice(0, 32);
  return name || 'Pemain';
}

/**
 * Bounded in-memory deduplicator for provider event IDs.
 * Returns true only for the first occurrence of a non-empty ID.
 */
export function createEventDeduplicator({ limit = 5000 } = {}) {
  const seen = new Map();
  return function isNewEvent(eventId) {
    const id = String(eventId ?? '').trim();
    if (!id) return true; // Fall back to the existing command throttle when provider IDs are absent.
    if (seen.has(id)) return false;
    seen.set(id, Date.now());
    if (seen.size > limit) {
      const oldest = seen.keys().next().value;
      seen.delete(oldest);
    }
    return true;
  };
}


/** Compare admin credentials without leaking token-prefix timing information. */
export function isAdminTokenValid(expectedToken, suppliedToken) {
  if (typeof expectedToken !== 'string' || expectedToken.length === 0) return false;
  if (typeof suppliedToken !== 'string') return false;
  const expected = Buffer.from(expectedToken, 'utf8');
  const supplied = Buffer.from(suppliedToken, 'utf8');
  if (expected.length !== supplied.length) return false;
  return cryptoTimingSafeEqual(expected, supplied);
}
