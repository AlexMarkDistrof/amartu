import { createRequire } from 'node:module';
// #ENG The y-websocket server uses CommonJS Yjs, so server modules share that same instance.
// #RU Сервер y-websocket использует CommonJS-версию Yjs, серверные модули разделяют этот экземпляр.
export const Y = createRequire(import.meta.url)('yjs');
