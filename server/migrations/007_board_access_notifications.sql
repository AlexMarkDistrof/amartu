CREATE FUNCTION notify_board_access_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'workspace_members' THEN
    IF TG_OP = 'UPDATE' AND OLD.role = NEW.role THEN RETURN NULL; END IF;
    PERFORM pg_notify('amartu_board_access_changed', json_build_object(
      'workspaceId', OLD.workspace_id, 'userId', OLD.user_id)::text);
  ELSIF TG_TABLE_NAME = 'sessions' THEN
    PERFORM pg_notify('amartu_board_access_changed', json_build_object('sessionId', OLD.id)::text);
  ELSE
    PERFORM pg_notify('amartu_board_access_changed', json_build_object('boardId', OLD.id)::text);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER workspace_members_board_access_changed
  AFTER UPDATE OF role OR DELETE ON workspace_members
  FOR EACH ROW EXECUTE FUNCTION notify_board_access_change();

CREATE TRIGGER sessions_board_access_changed
  AFTER UPDATE OF expires_at OR DELETE ON sessions
  FOR EACH ROW EXECUTE FUNCTION notify_board_access_change();

CREATE TRIGGER boards_archive_access_changed
  AFTER UPDATE OF archived_at ON boards
  FOR EACH ROW WHEN (OLD.archived_at IS DISTINCT FROM NEW.archived_at)
  EXECUTE FUNCTION notify_board_access_change();
