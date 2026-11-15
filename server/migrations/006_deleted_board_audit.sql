CREATE INDEX IF NOT EXISTS audit_events_deleted_board_idx
  ON audit_events(entity_id) WHERE entity_type = 'board' AND action = 'board.deleted';
