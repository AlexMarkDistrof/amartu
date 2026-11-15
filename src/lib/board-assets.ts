import { api, apiUrl } from './api';
import { IMAGE_TYPES, MAX_IMAGE_BYTES, isImageId } from './image-formats.js';

export type BoardImageUpload = { id: string; width: number; height: number };

function imagePath(boardId: string, imageId?: string) {
  if (imageId !== undefined && !isImageId(imageId))
    throw new Error('Некорректная ссылка на изображение.');
  return `/api/boards/${encodeURIComponent(boardId)}/images${imageId ? `/${imageId}` : ''}`;
}

export function uploadBoardImage(boardId: string, file: Blob) {
  if (!IMAGE_TYPES.includes(file.type)) throw new Error('Выберите статический PNG, JPEG или WebP.');
  if (!file.size || file.size > MAX_IMAGE_BYTES)
    throw new Error('Максимальный размер изображения — 8 МиБ.');
  return api<BoardImageUpload>(imagePath(boardId), {
    method: 'POST',
    body: file,
    headers: { 'content-type': file.type },
  });
}

export function getImageAccess(boardId: string, imageId: string, signal?: AbortSignal) {
  return api<{ expires: number; signature: string }>(`${imagePath(boardId, imageId)}/access`, {
    signal,
  });
}

export async function fetchBoardImage(boardId: string, imageId: string, signal?: AbortSignal) {
  const { expires, signature } = await getImageAccess(boardId, imageId, signal);
  const query = new URLSearchParams({ expires: String(expires), signature });
  const response = await fetch(apiUrl(`${imagePath(boardId, imageId)}?${query}`), {
    credentials: 'include',
    signal,
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok || !IMAGE_TYPES.includes(response.headers.get('content-type') ?? '')) {
    throw new Error('Изображение недоступно на этой доске.');
  }
  const blob = await response.blob();
  if (!blob.size || blob.size > MAX_IMAGE_BYTES)
    throw new Error('Недопустимый размер изображения.');
  return blob;
}

const mountedImages = new Map<
  string,
  { pending: Promise<ImageBitmap>; controller: AbortController; references: number }
>();

export function acquireBoardBitmap(boardId: string, imageId: string) {
  const key = `${boardId}/${imageId}`;
  let entry = mountedImages.get(key);
  if (!entry) {
    const controller = new AbortController();
    const pending = fetchBoardImage(boardId, imageId, controller.signal).then((blob) =>
      createImageBitmap(blob),
    );
    entry = { controller, pending, references: 0 };
    mountedImages.set(key, entry);
  }
  const { controller, pending } = entry;
  const current = entry;
  current.references++;
  return {
    pending,
    release() {
      if (--current.references > 0) return;
      mountedImages.delete(key);
      controller.abort();
      void pending.then(
        (bitmap) => bitmap.close(),
        () => undefined,
      );
    },
  };
}

export function imageDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Не удалось подготовить изображение для экспорта.'));
    reader.readAsDataURL(blob);
  });
}
