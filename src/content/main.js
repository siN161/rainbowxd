// Runs on Letterboxd list pages: shows the button, opens the overlay and fetches
// Letterboxd pages on the overlay's behalf (same requests the page itself makes).
import {
  LIST_PATH, LIST_PAGE_PATH, POSTER_INFO_PATH, POSTER_URL_PREFIX, LIST, LIVE, listBasePath,
  editPathOf, HANDOVER_KEY,
} from '../shared/selectors.js';
import { validMoves } from '../shared/reorder.js';
import { addSearch, indexKey } from './search.js';

const HANDOVER_MINUTES = 5; // how long the editor page may take to pick the order up

const t = (key) => chrome.i18n.getMessage(key) || key;
const match = LIST_PATH.exec(location.pathname);
const overlayUrl = chrome.runtime.getURL('src/app/overlay.html');
let frame = null;

if (match && document.querySelector(LIVE.listPage) && !document.getElementById('rainbowxd-button')) {
  addButton();
  addSearch(listBasePath(match[1], match[2])).catch((error) => console.warn('Rainbowxd: search field failed.', error));
}

function addButton() {
  const host = document.createElement('div');
  host.id = 'rainbowxd-button';
  host.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483000;';
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    button { all: initial; display: inline-flex; align-items: center; gap: 9px; cursor: pointer;
      font: 600 14px/1 system-ui, sans-serif; color: #f2f2f4; background: #17181c;
      padding: 11px 16px 11px 12px; border-radius: 999px; border: 1px solid #3a3c44;
      box-shadow: 0 6px 22px rgba(0, 0, 0, .55); }
    button:hover { background: #22242a; border-color: #5a5d68; }
    button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    img { height: 20px; width: auto; padding-right: 11px; border-right: 1px solid #3a3c44; }
    i { width: 16px; height: 16px; border-radius: 50%;
      background: conic-gradient(#ff5d5d, #ffb13d, #f3e84a, #55d17a, #45b9e8, #7a6cf0, #e85bc0, #ff5d5d); }
    @keyframes pulse { 0%, 100% { box-shadow: 0 6px 22px rgba(0, 0, 0, .55); }
      50% { box-shadow: 0 6px 22px rgba(0, 0, 0, .55), 0 0 0 7px rgba(244, 211, 94, .55); } }
    button.new { animation: pulse 1.2s ease-in-out 3; }
    @media (prefers-reduced-motion: reduce) { button.new { animation: none; border-color: #f4d35e; } }`;
  const button = document.createElement('button');
  button.type = 'button';
  // The logo; if the page refuses the image, the small rainbow dot takes its place.
  const logo = document.createElement('img');
  logo.alt = 'Rainbowxd';
  logo.addEventListener('error', () => logo.replaceWith(document.createElement('i')));
  logo.src = chrome.runtime.getURL('icons/logo.png');
  button.append(logo, t('buttonLabel'));
  button.title = t('buttonTitle');
  button.addEventListener('click', openOverlay);
  root.append(style, button);
  document.body.append(host);
  // The very first time, the button draws attention to itself.
  chrome.storage.local.get('seenButton').then((seen) => {
    if (seen.seenButton) return;
    button.classList.add('new');
    return chrome.storage.local.set({ seenButton: true });
  }).catch(() => {});
}

function openOverlay() {
  if (frame) return;
  frame = document.createElement('iframe');
  frame.src = overlayUrl;
  frame.title = t('buttonLabel');
  frame.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;border:0;margin:0;padding:0;' +
    'z-index:2147483647;background:#0e0f12;color-scheme:dark;';
  const previousOverflow = document.documentElement.style.overflow;
  document.documentElement.style.overflow = 'hidden';

  const close = () => {
    frame?.remove();
    frame = null;
    document.documentElement.style.overflow = previousOverflow;
  };

  frame.addEventListener('load', () => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (event) => handleRequest(event.data, channel.port1, close);
    // Built by hand: URL.origin is not dependable for extension addresses in every browser.
    const overlayOrigin = overlayUrl.split('/').slice(0, 3).join('/');
    frame.contentWindow.postMessage({ type: 'rainbowxd-init', init: pageInfo() }, overlayOrigin, [channel.port2]);
    frame.focus();
  }, { once: true });
  document.body.append(frame);
}

/** What only the open page knows: which list, how wide its grid is, which posters are already loaded. */
function pageInfo() {
  const [, user, slug] = match;
  const entries = [...document.querySelectorAll(LIVE.entry)];
  const firstTop = entries[0]?.offsetTop;
  const columns = entries.filter((el) => el.offsetTop === firstTop).length;
  const loaded = {};
  for (const el of entries) {
    try {
      const uid = JSON.parse(el.querySelector(LIVE.poster)?.getAttribute(LIST.identifier) ?? '{}').uid;
      const src = el.querySelector(LIVE.image)?.currentSrc ?? '';
      if (uid && src.startsWith(POSTER_URL_PREFIX)) loaded[uid] = src;
    } catch { /* this poster is simply looked up the normal way */ }
  }
  return { user, slug, basePath: listBasePath(user, slug), columns, loaded };
}

async function handleRequest(message, port, close) {
  if (message?.type === 'close') return close();
  if (message?.type === 'apply') return openEditorWith(message, port);
  if (message?.type !== 'fetch') return;
  const { id, path } = message;
  const basePath = listBasePath(match[1], match[2]);
  // Only pages of this list and poster lookups; nothing else is ever requested.
  const allowed = typeof path === 'string' &&
    ((LIST_PAGE_PATH.test(path) && path.startsWith(basePath)) || POSTER_INFO_PATH.test(path));
  if (!allowed) return port.postMessage({ id, status: 0, error: 'address not allowed' });
  try {
    const response = await fetch(path, { credentials: 'same-origin', redirect: 'follow' });
    port.postMessage({ id, status: response.status, text: await response.text() });
  } catch (error) {
    port.postMessage({ id, status: 0, error: String(error) });
  }
}

/**
 * Leaves the new order for the editor page and goes there. Nothing is sent or saved:
 * the editor shows the order as unsaved changes, and the owner decides.
 */
function openEditorWith(message, port) {
  const refuse = (error) => port.postMessage({ type: 'apply-result', ok: false, error });
  const panel = document.querySelector(LIVE.panel);
  const editPath = editPathOf(listBasePath(match[1], match[2]));
  // Only for the owner, and only to the editor of this very list.
  if (panel?.getAttribute(LIST.panelCanUpdate) !== 'true' || panel.getAttribute(LIST.panelEditUrl) !== editPath) {
    return refuse('not-owner');
  }
  if (!validMoves(message.moves, message.count)) return refuse('invalid');
  try {
    localStorage.setItem(HANDOVER_KEY, JSON.stringify({
      path: editPath, moves: message.moves, count: message.count, until: Date.now() + HANDOVER_MINUTES * 60_000, tries: 0,
    }));
  } catch {
    return refuse('storage');
  }
  // The positions the search remembered are about to change.
  try { sessionStorage.removeItem(indexKey(listBasePath(match[1], match[2]))); } catch { /* it expires anyway */ }
  port.postMessage({ type: 'apply-result', ok: true });
  location.assign(editPath);
}
