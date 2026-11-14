declare const __AMARTU_WS_URL__: string;
declare const __AMARTU_ROOM__: string;
declare const __AMARTU_MANAGED__: boolean;

declare global {
  interface Window {
    /** Optional runtime override, useful when the same bundle is deployed to several environments. */
    __AMARTU_CONFIG__?: {
      websocketUrl?: string;
      roomName?: string;
      boardId?: string;
      apiUrl?: string;
      managed?: boolean;
    };
  }
}

import { resolveBoardId } from './board-id.js';

const runtimeConfig = window.__AMARTU_CONFIG__;
const defaultRoomName = runtimeConfig?.roomName || __AMARTU_ROOM__;

export const syncConfig = {
  managed: runtimeConfig?.managed ?? __AMARTU_MANAGED__,
  websocketUrl: runtimeConfig?.websocketUrl || __AMARTU_WS_URL__,
  boardId: resolveBoardId(window.location.search, runtimeConfig?.boardId || defaultRoomName),
} as const;
