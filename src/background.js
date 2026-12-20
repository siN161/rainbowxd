// Background script (service worker in Chrome, background script in Firefox).
// Its only job: load a poster image and hand back a tiny copy of its pixels.
// A page cannot read the pixels of images from another site; the background can,
// because the extension has permission for the poster address.
// Kept free of imports so the same file works as a classic script in both browsers.

const ownOrigin = chrome.runtime.getURL('');
const siteHost = 'letterboxd.com';
// Image addresses the extension may read: every host permission except the site itself.
const imagePrefixes = (chrome.runtime.getManifest().host_permissions ?? [])
  .filter((pattern) => new URL(pattern.replace('*', '')).hostname !== siteHost)
  .map((pattern) => pattern.replace(/\*$/, ''));

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Only the extension's own overlay page may ask.
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(ownOrigin)) return false;
  if (message?.type !== 'pixels') return false;
  loadPixels(message).then(sendResponse, (error) => sendResponse({ ok: false, status: 0, error: String(error) }));
  return true; // answer follows asynchronously
});

async function loadPixels({ url, width, height, crop }) {
  if (typeof url !== 'string' || !imagePrefixes.some((prefix) => url.startsWith(prefix))) {
    return { ok: false, status: 0, error: 'address not allowed' };
  }
  width = Math.min(200, Math.max(1, width | 0));
  height = Math.min(200, Math.max(1, height | 0));
  crop = Math.min(0.2, Math.max(0, Number(crop) || 0));

  const response = await fetch(url, { credentials: 'omit', referrer: '' });
  if (!response.ok) return { ok: false, status: response.status };
  const bitmap = await createImageBitmap(await response.blob());
  const mx = Math.round(bitmap.width * crop), my = Math.round(bitmap.height * crop);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, mx, my, bitmap.width - 2 * mx, bitmap.height - 2 * my, 0, 0, width, height);
  bitmap.close();
  const rgba = ctx.getImageData(0, 0, width, height).data;

  // Messages carry JSON only, so the RGB bytes travel as base64 text.
  let binary = '';
  for (let i = 0; i < rgba.length; i += 4) binary += String.fromCharCode(rgba[i], rgba[i + 1], rgba[i + 2]);
  return { ok: true, status: response.status, width, height, rgb: btoa(binary) };
}
