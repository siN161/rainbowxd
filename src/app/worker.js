// Does the number crunching off the main thread so the overlay stays responsive.
import { extractFeatures } from '../shared/features.js';
import { sortPosters } from '../shared/sort.js';

export function handle(message) {
  if (message.type === 'features') {
    const binary = atob(message.rgb);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return extractFeatures(bytes, message.width, message.height);
  }
  if (message.type === 'sort') return sortPosters(message.items, message.settings);
  throw new Error(`unknown task ${message.type}`);
}

// Only when running as a worker; the overlay imports handle() directly as a fallback.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = (event) => {
    const { id, ...message } = event.data;
    try {
      self.postMessage({ id, result: handle(message) });
    } catch (error) {
      self.postMessage({ id, error: String(error?.message ?? error) });
    }
  };
}
