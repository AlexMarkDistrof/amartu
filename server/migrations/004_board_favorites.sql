CREATE TABLE IF NOT EXISTS board_favorites (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  board_id VARCHAR(64) NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, board_id)
);
CREATE INDEX IF NOT EXISTS board_favorites_board_id_idx ON board_favorites(board_id);
