// src/utils/uuid.ts

/**
 * Генерирует UUID v4.
 * Использует crypto.randomUUID(), если он доступен (Secure Context: HTTPS, localhost).
 * В противном случае использует crypto.getRandomValues(), который работает и по HTTP.
 */
export function generateUUID(): string {
  // 1. Пробуем нативный метод
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  // 2. Резервный вариант через getRandomValues (работает в HTTP)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = crypto.getRandomValues(new Uint8Array(1))[0] % 16;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  // 3. Крайний случай (не должен произойти в современном браузере)
  throw new Error('Не удалось сгенерировать UUID: crypto API недоступен');
}
