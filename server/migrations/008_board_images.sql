CREATE TABLE board_images (
  id UUID PRIMARY KEY,
  board_id VARCHAR(64) NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  digest BYTEA NOT NULL CHECK (octet_length(digest) = 32),
  signing_key BYTEA NOT NULL CHECK (octet_length(signing_key) = 32),
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp')),
  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 2048),
  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 2048),
  pixels BYTEA NOT NULL CHECK (octet_length(pixels) BETWEEN 1 AND 8388608),
  UNIQUE (board_id, digest)
);
