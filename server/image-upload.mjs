import { createConnection } from 'node:net';
import sharp from 'sharp';
import {
  IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_PIXELS,
  MAX_IMAGE_SIDE,
} from '../src/lib/image-formats.js';
import { HttpError } from './http-error.mjs';

const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_STORED_SIDE = 2048;
const SCAN_TIMEOUT = 15_000;

function invalidImage() {
  return new HttpError(415, 'Файл не является корректным статическим PNG, JPEG или WebP.');
}

function imageFormat(bytes) {
  if (bytes.subarray(0, 8).equals(PNG)) {
    // #ENG Some PNG decoders only expose the first frame of an APNG.
    // #RU Некоторые декодеры PNG показывают только первый кадр APNG.
    let offset = 8;
    while (offset + 12 <= bytes.length) {
      const length = bytes.readUInt32BE(offset);
      const type = bytes.toString('ascii', offset + 4, offset + 8);
      offset += length + 12;
      if (type === 'acTL' || type === 'fcTL' || type === 'fdAT') break;
      if (type === 'IEND' && length === 0 && offset === bytes.length) return 'png';
    }
    throw invalidImage();
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (
    bytes.length >= 20 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    if (bytes.readUInt32LE(4) + 8 !== bytes.length) throw invalidImage();
    for (let offset = 12; offset < bytes.length;) {
      if (offset + 8 > bytes.length) throw invalidImage();
      const type = bytes.toString('ascii', offset, offset + 4);
      if (type === 'ANIM' || type === 'ANMF') throw invalidImage();
      const size = bytes.readUInt32LE(offset + 4);
      offset += 8 + size + (size % 2);
      if (offset > bytes.length) throw invalidImage();
    }
    return 'webp';
  }
  throw invalidImage();
}

function scannerUnavailable() {
  return new HttpError(503, 'Проверка файлов временно недоступна. Повторите загрузку позже.');
}

export function scanImage(bytes) {
  const host = process.env.AMARTU_CLAMD_HOST;
  const port = Number(process.env.AMARTU_CLAMD_PORT || 3310);
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) throw scannerUnavailable();
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host, port });
    const timer = setTimeout(() => finish(scannerUnavailable()), SCAN_TIMEOUT);
    let result = '';
    let settled = false;
    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(error);
      else resolve();
    }
    socket.on('error', () => finish(scannerUnavailable()));
    socket.on('close', () => finish(scannerUnavailable()));
    socket.once('connect', () => {
      const size = Buffer.alloc(4);
      size.writeUInt32BE(bytes.length);
      socket.cork();
      socket.write('zINSTREAM\0');
      socket.write(size);
      socket.write(bytes);
      socket.write(Buffer.alloc(4));
      socket.uncork();
    });
    socket.on('data', (chunk) => {
      result += chunk.toString('ascii');
      if (result.length > 1024) return finish(scannerUnavailable());
      if (!result.endsWith('\0')) return;
      if (result === 'stream: OK\0') return finish();
      if (result.endsWith(' FOUND\0'))
        return finish(new HttpError(422, 'Файл не прошёл антивирусную проверку.'));
      finish(scannerUnavailable());
    });
  });
}

export async function readImageBody(request) {
  const contentType = request.headers['content-type'];
  if (!IMAGE_TYPES.includes(contentType) || request.headers['content-encoding'])
    throw invalidImage();
  if (Number(request.headers['content-length']) > MAX_IMAGE_BYTES)
    throw new HttpError(413, 'Максимальный размер изображения — 8 МиБ.');
  const chunks = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > MAX_IMAGE_BYTES)
      throw new HttpError(413, 'Максимальный размер изображения — 8 МиБ.');
    chunks.push(chunk);
  }
  return { bytes: Buffer.concat(chunks, length), contentType };
}

export async function normalizeImage(bytes, contentType, scan = scanImage) {
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES)
    throw new HttpError(413, 'Максимальный размер изображения — 8 МиБ.');
  const format = imageFormat(bytes);
  if (contentType !== `image/${format}`) throw invalidImage();
  await scan(bytes);
  try {
    const input = sharp(bytes, {
      failOn: 'warning',
      limitInputPixels: MAX_IMAGE_PIXELS,
      unlimited: false,
    });
    const metadata = await input.metadata();
    if (metadata.format !== format || (metadata.pages ?? 1) !== 1) throw invalidImage();
    if (Math.max(metadata.width, metadata.height) > MAX_IMAGE_SIDE)
      throw new HttpError(413, 'Сторона изображения не должна превышать 4096 пикселей.');
    if (metadata.width * metadata.height > MAX_IMAGE_PIXELS)
      throw new HttpError(413, 'Допустимо не более 12 мегапикселей.');
    const resized = input.autoOrient().resize({
      width: MAX_STORED_SIDE,
      height: MAX_STORED_SIDE,
      fit: 'inside',
      withoutEnlargement: true,
    });
    if (format === 'jpeg') resized.jpeg({ quality: 90, chromaSubsampling: '4:4:4' });
    else if (format === 'webp') resized.webp({ quality: 90 });
    else resized.png();
    const { data, info } = await resized.toBuffer({ resolveWithObject: true });
    if (data.length > MAX_IMAGE_BYTES)
      throw new HttpError(413, 'Изображение после обработки превышает 8 МиБ.');
    return { data, mimeType: contentType, width: info.width, height: info.height };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error.message.includes('pixel limit'))
      throw new HttpError(413, 'Допустимо не более 12 мегапикселей.');
    throw invalidImage();
  }
}
