import { writable } from 'svelte/store';

const _toasts = writable([]);
export const toasts = { subscribe: _toasts.subscribe };

export function showToast(message, type = 'info', duration = 5000) {
  const id = Date.now();
  _toasts.update((t) => [...t, { id, message, type }]);
  if (duration > 0) setTimeout(() => removeToast(id), duration);
}

export function removeToast(id) {
  _toasts.update((t) => t.filter((x) => x.id !== id));
}
