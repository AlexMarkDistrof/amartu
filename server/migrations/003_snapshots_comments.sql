CREATE TABLE IF NOT EXISTS board_snapshots (
  id UUID PRIMARY KEY,
  board_id VARCHAR(64) NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  title VARCHAR(160) NOT NULL,
  snapshot_data BYTEA NOT NULL,
  last_update_id BIGINT NOT NULL DEFAULT 0,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS board_snapshots_board_created_idx ON board_snapshots(board_id, created_at DESC);

CREATE TABLE IF NOT EXISTS comment_threads (
  id UUID PRIMARY KEY,
  board_id VARCHAR(64) NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  object_id VARCHAR(256),
  created_by UUID NOT NULL REFERENCES users(id),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS comment_threads_board_idx ON comment_threads(board_id, created_at);
CREATE TABLE IF NOT EXISTS thread_comments (
  id UUID PRIMARY KEY,
  thread_id UUID NOT NULL REFERENCES comment_threads(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES users(id),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 10000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
