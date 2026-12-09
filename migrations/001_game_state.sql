-- V3 durable game-state storage.
-- Keep the complete engine snapshot in one row so each accepted game action
-- can be committed atomically before it is broadcast to connected clients.
-- The singleton row also prevents split-brain state across multiple app replicas.
CREATE TABLE IF NOT EXISTS game_state (
  singleton_id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (singleton_id = 1),
  state JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Explicitly restrict application access to the single state row.
COMMENT ON TABLE game_state IS
  'Singleton durable state for TTS & Word Wheel LIVE V3; updated transactionally by the application.';
