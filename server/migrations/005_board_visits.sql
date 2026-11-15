CREATE TABLE IF NOT EXISTS board_visits (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  board_id VARCHAR(64) NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  last_opened_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, board_id)
);
CREATE INDEX IF NOT EXISTS board_visits_board_id_idx ON board_visits(board_id);
