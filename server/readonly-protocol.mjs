// #ENG Viewers may request state and publish presence, while document updates require editing rights.
// #RU Читатель запрашивает состояние и передаёт присутствие, изменение документа требует прав редактора.
import { createDecoder, readVarUint } from 'lib0/decoding';

export function isReadOnlyMessage(data) {
  try {
    const decoder = createDecoder(new Uint8Array(data));
    const type = readVarUint(decoder);
    // #ENG Sync step 1 requests state without modifying the document.
    // #RU Первый шаг синхронизации запрашивает состояние без изменения документа.
    return type === 1 || (type === 0 && readVarUint(decoder) === 0);
  } catch {
    return false;
  }
}
