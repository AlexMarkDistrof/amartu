import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';

export const STORAGE_MESSAGE = 127;
export function encodeStorageMessage(value) {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, STORAGE_MESSAGE);
  encoding.writeVarString(encoder, JSON.stringify(value));
  return encoding.toUint8Array(encoder);
}
export function readStoragePayload(decoder) {
  const text = decoding.readVarString(decoder);
  if (text.length > 2000) throw new Error('Storage message is too large');
  return JSON.parse(text);
}
