// Runs on the edit page of a list. If the list page left a new order (see openEditorWith in
// main.js), it is handed to Letterboxd's editor as a series of moves, the same thing the
// editor records when entries are dragged. The editor then shows the list in the new order
// with unsaved changes. This script never saves and never submits anything.
import { EDIT_PATH, EDITOR, HANDOVER_KEY, ISSUES_URL } from '../shared/selectors.js';
import { validMoves } from '../shared/reorder.js';

const READY_TIMEOUT_MS = 45_000;
const MAX_TRIES = 2;
const t = (key, ...subs) => chrome.i18n.getMessage(key, subs.map(String)) || key;

const job = readJob();
if (job) start();

function readJob() {
  try {
    const raw = localStorage.getItem(HANDOVER_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    const ok = EDIT_PATH.test(location.pathname) && data.path === location.pathname
      && data.until > Date.now() && validMoves(data.moves, data.count);
    if (!ok) { if (!(data.until > Date.now())) localStorage.removeItem(HANDOVER_KEY); return null; }
    return data;
  } catch {
    return null;
  }
}

const forget = () => { try { localStorage.removeItem(HANDOVER_KEY); } catch { /* nothing to do */ } };

function start() {
  const found = document.querySelector(EDITOR.root);
  if (found) return handOver(found);
  // The page is still being read: wait for the editor's element to appear.
  const observer = new MutationObserver(() => {
    const root = document.querySelector(EDITOR.root);
    if (!root) return;
    observer.disconnect();
    handOver(root);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', () => {
    if (document.querySelector(EDITOR.root)) return;
    observer.disconnect();
    forget();
    showNote('changed');
  }, { once: true });
}

function handOver(root) {
  const present = root.getAttribute(EDITOR.updates);
  if (present !== null && present.trim() !== '[]') {
    // The editor already starts with changes of its own (for instance after an import).
    forget();
    return showNote('busy');
  }
  root.setAttribute(EDITOR.updates, JSON.stringify(
    job.moves.map(([position, newPosition]) => ({ action: EDITOR.moveAction, position, newPosition })),
  ));
  watch(root);
}

/** Waits until the editor has loaded the entries, then checks that it took the order. */
function watch(root) {
  const started = Date.now();
  const timer = setInterval(() => {
    const failed = root.querySelector(EDITOR.failed);
    const ready = root.querySelector(EDITOR.ready);
    if (!failed && !ready && Date.now() - started < READY_TIMEOUT_MS) return;
    clearInterval(timer);
    const save = root.querySelector(EDITOR.save);
    if (ready && !failed && save && !save.disabled) {
      forget();
      return showNote('done');
    }
    if (ready && !failed && save && job.tries + 1 < MAX_TRIES) {
      // The editor started before the order was in place. One more attempt.
      try { localStorage.setItem(HANDOVER_KEY, JSON.stringify({ ...job, tries: job.tries + 1 })); } catch { forget(); }
      return showNote('retry');
    }
    forget();
    showNote('failed');
  }, 400);
}

function showNote(kind) {
  const texts = {
    done: ['editorDoneTitle', t('editorDoneText', job.moves.length)],
    retry: ['editorRetryTitle', t('editorRetryText')],
    failed: ['editorFailedTitle', t('editorFailedText')],
    busy: ['editorFailedTitle', t('editorBusyText')],
    changed: ['errorChangedTitle', t('errorChangedText')],
  }[kind];
  const place = () => {
    const host = document.createElement('div');
    host.id = 'rainbowxd-note';
    host.style.cssText = 'position:fixed;left:20px;bottom:20px;z-index:2147483000;max-width:380px;';
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      section { font: 14px/1.45 system-ui, sans-serif; color: #e9eaee; background: #17181c; border: 1px solid #454955;
        border-left: 4px solid ${kind === 'done' ? '#f4d35e' : '#ff8a7a'}; border-radius: 8px; padding: 12px 14px;
        box-shadow: 0 8px 28px rgba(0, 0, 0, .6); }
      h2 { font-size: 14px; margin: 0 0 6px; }
      p { margin: 0 0 10px; color: #c9ccd6; }
      div { display: flex; flex-wrap: wrap; gap: 8px; }
      button, a { font: 600 13px/1 system-ui, sans-serif; padding: 7px 11px; border-radius: 6px; cursor: pointer;
        border: 1px solid #454955; background: transparent; color: #e9eaee; text-decoration: none; }
      button.main { background: #f4d35e; color: #17150a; border-color: transparent; }`;
    const box = document.createElement('section');
    box.setAttribute('role', 'status');
    const title = document.createElement('h2');
    title.textContent = t(texts[0]);
    const text = document.createElement('p');
    text.textContent = texts[1];
    const row = document.createElement('div');
    const button = (label, main, action) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = t(label);
      if (main) b.className = 'main';
      b.addEventListener('click', action);
      row.append(b);
    };
    if (kind === 'done') {
      button('editorHide', true, () => host.remove());
      button('editorDiscard', false, () => location.reload()); // nothing was saved, so this restores the old order
    } else if (kind === 'retry') {
      button('editorTryAgain', true, () => location.reload());
    } else {
      const link = document.createElement('a');
      link.href = ISSUES_URL;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = t('reportIssue');
      row.append(link);
      button('editorHide', false, () => host.remove());
    }
    box.append(title, text, row);
    root.append(style, box);
    document.body.append(host);
  };
  if (document.body) place();
  else document.addEventListener('DOMContentLoaded', place, { once: true });
}
