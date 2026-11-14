export const DEFAULT_BOARD_ID = 'amartu-room';

const BOARD_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

export function isBoardId(value) {
  return typeof value === 'string' && BOARD_ID_PATTERN.test(value);
}

export function resolveBoardId(search, fallback = DEFAULT_BOARD_ID) {
  const safeFallback = isBoardId(fallback) ? fallback : DEFAULT_BOARD_ID;
  const requestedId = new URLSearchParams(search).get('board')?.trim();

  return isBoardId(requestedId) ? requestedId : safeFallback;
}
