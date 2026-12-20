// The overlay: collects the list, analyses the posters, shows the sorted preview and
// hands the new order to Letterboxd's list editor (or, for someone else's list, offers it
// as a file). Runs as an extension page inside an iframe on the list page.
import { parseListPage, parsePosterInfo, isPosterUrl, PageChangedError } from '../shared/parse.js';
import { ISSUES_URL, AUTHOR_URL, SITE_ORIGIN, LIST_PAGE_PATH, posterInfoPath } from '../shared/selectors.js';
import { FEATURE_VERSION, THUMB_WIDTH, THUMB_HEIGHT, EDGE_CROP } from '../shared/features.js';
import { DEFAULT_SETTINGS, PINS, HUE_PINS, normaliseSettings } from '../shared/sort.js';
import { buildImportCsv, csvFileNames } from '../shared/csv.js';
import { oklabToRgb, rgbToHex } from '../shared/color.js';
import { movesBetween } from '../shared/reorder.js';
import { describeMove, describeGroup, moveGroup, applyMoves, mirrorMoves, cleanSteps, withoutPosters } from '../shared/moves.js';

const POSTER_PARALLEL = 4; // posters in flight at the same time
const PAGE_PAUSE_MS = 700; // between two list pages
const LOOKUP_PAUSE_MS = 120; // after each poster lookup, per lane
const RETRY_PAUSES_MS = [3000, 8000]; // waits before a refused request is tried again
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_PAGES = 300;
const SETTINGS_KEY = 'settings2'; // renamed when the defaults changed, so old stored values do not hide them
const OLD_KEYS = ['settings'];

const $ = (id) => document.getElementById(id);
const t = (key, ...subs) => chrome.i18n.getMessage(key, subs.map(String)) || key;
const FOLDS = [...document.querySelectorAll('details.fold')];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class RateLimitError extends Error {}
class LoadError extends Error {}

let port = null, init = null;
let runToken = 0;
let list = null;
let originalOrder = [];
const entries = new Map(); // id -> entry
const features = new Map(); // id -> number[]
const posterUrls = new Map(); // id -> image URL
const cells = new Map(); // id -> element
let order = [], info = {}, counts = { colour: 0, neutral: 0, missing: 0 };
let settings = { ...DEFAULT_SETTINGS }, listLayout = false, showGuide = true, showTips = true, showSearch = true;
let gridTip = true; // the hint about the Letterboxd grid, until it is dismissed
let justMoved = false, changes = 0, settingsTimer = null;
const READY_AFTER = 3;
let sortedOrder = []; // what the sorting produced, before posters were placed by hand
let colourOrder = []; // the colour sorting itself, also while an order from a file is shown
// Manual placements, and those taken back (for redo). One step = the posters of one drop.
let moves = [], undone = [];
const pins = new Map(); // id -> 'light' | 'colour' | 'dark' | 'hue:…': sorted as that, whatever the poster looks like
const pinPosters = new Map(); // id -> which poster the film had when it was pinned
const movePosters = new Map(); // id -> which poster the film had when it was last placed by hand
let droppedPins = 0; // pins removed in this run because the poster is a different one now
let droppedMoves = 0; // the same for posters placed by hand
const selected = new Set();
let anchor = null; // where a shift-click range starts
// An order loaded from a file by an earlier version, kept so that such a list still opens as
// it was left. While it is set it takes the place of the colour sorting.
let loaded = null; // {order: string[], found, notInFile, notInList}
const placed = () => applyMoves(sortedOrder, moves.flat());

// ---------------------------------------------------------------- start-up

for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
for (const el of document.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
document.documentElement.lang = chrome.i18n.getUILanguage();
for (const el of document.querySelectorAll('[data-author-link]')) el.href = AUTHOR_URL;
document.title = t('overlayTitle');

window.addEventListener('message', (event) => {
  // The first message from the list page hands over the channel to the content script.
  if (port || event.source !== window.parent || event.origin !== SITE_ORIGIN) return;
  if (event.data?.type !== 'rainbowxd-init' || !event.ports[0]) return;
  init = readInit(event.data.init);
  if (!init) return showError('changed', 'unexpected start message');
  port = event.ports[0];
  port.onmessage = (reply) => (reply.data?.type === 'apply-result' ? applyAnswered(reply.data) : settleRequest(reply.data));
  start();
});

/** The page could send anything; keep only values of the expected shape. */
function readInit(raw) {
  if (!raw || typeof raw.basePath !== 'string' || !LIST_PAGE_PATH.test(raw.basePath) || /\/page\//.test(raw.basePath)) return null;
  const loaded = {};
  for (const [uid, url] of Object.entries(raw.loaded ?? {})) if (isPosterUrl(url)) loaded[uid] = url;
  const columns = Number.isInteger(raw.columns) && raw.columns > 0 && raw.columns <= 60 ? raw.columns : 0;
  return { basePath: raw.basePath, slug: String(raw.slug ?? 'list').slice(0, 120), columns, loaded };
}

async function start() {
  const stored = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY] ?? {};
  settings = normaliseSettings(stored);
  listLayout = Boolean(stored.listLayout);
  showGuide = stored.showGuide !== false;
  showTips = stored.showTips !== false;
  showSearch = stored.showSearch !== false;
  gridTip = stored.gridTip !== false;
  // The slider groups start folded; one that was opened stays open the next time.
  const open = Array.isArray(stored.open) ? stored.open : [];
  for (const fold of FOLDS) fold.open = open.includes(fold.id);
  if (init.columns) settings.columns = init.columns;
  chrome.storage.local.remove(OLD_KEYS).catch(() => {});
  await loadListState();
  startWorker();
  bindControls();
  // The intro shows on top of the loading screen until "Don't show again" was chosen; "?" brings it back.
  const seen = await chrome.storage.local.get('seenIntro').catch(() => ({}));
  if (!seen.seenIntro) $('intro').showModal();
  run();
}

// What was arranged by hand is remembered per list, in this browser only.
const listKey = () => `list:${init.basePath}`;
let listTimer = 0;

async function loadListState() {
  try {
    const stored = (await chrome.storage.local.get(listKey()))[listKey()];
    moves = cleanSteps(stored?.moves);
    for (const [id, pin] of Object.entries(stored?.pins ?? {})) {
      if (!PINS.includes(pin)) continue;
      pins.set(id, pin);
      const poster = stored.pinPosters?.[id];
      if (typeof poster === 'string') pinPosters.set(id, poster);
    }
    for (const [id, poster] of Object.entries(stored?.movePosters ?? {})) {
      if (typeof poster === 'string') movePosters.set(id, poster);
    }
    const file = stored?.loaded;
    if (Array.isArray(file?.order) && file.order.every((id) => typeof id === 'string')) {
      loaded = { order: file.order, found: Number(file.found) || 0, notInFile: Number(file.notInFile) || 0, notInList: Number(file.notInList) || 0 };
    }
  } catch { /* starting without it is fine */ }
}

function writeListState() {
  clearTimeout(listTimer);
  const done = moves.length || pins.size || loaded
    ? chrome.storage.local.set({ [listKey()]: {
      moves, pins: Object.fromEntries(pins), pinPosters: Object.fromEntries(pinPosters),
      movePosters: Object.fromEntries(movePosters), loaded,
    } })
    : chrome.storage.local.remove(listKey());
  return done.catch(() => {});
}

function saveListState() {
  clearTimeout(listTimer);
  listTimer = setTimeout(writeListState, 300);
}

// ----------------------------------------------- requests via the list page

const pending = new Map();
let requestId = 0;

/** Asks the content script to fetch a Letterboxd address (same origin as the page). */
function fetchViaPage(path) {
  return new Promise((resolve) => {
    const id = ++requestId;
    const timer = setTimeout(() => settleRequest({ id, status: 0, error: 'timeout' }), REQUEST_TIMEOUT_MS);
    pending.set(id, { resolve, timer });
    port.postMessage({ type: 'fetch', id, path });
  });
}

function settleRequest(reply) {
  const job = pending.get(reply?.id);
  if (!job) return;
  pending.delete(reply.id);
  clearTimeout(job.timer);
  job.resolve(reply);
}

const isBlocked = (status) => status === 403 || status === 429;

/**
 * Letterboxd occasionally refuses a single request (seen on the very first poster
 * lookup) and answers normally right after. So a refusal is retried after a pause,
 * and only repeated refusals stop the run.
 */
async function fetchPatiently(path) {
  let reply = await fetchViaPage(path);
  for (const pause of RETRY_PAUSES_MS) {
    if (!isBlocked(reply.status)) break;
    await sleep(pause);
    reply = await fetchViaPage(path);
  }
  if (isBlocked(reply.status)) throw new RateLimitError();
  return reply;
}

// ------------------------------------------------------------------ worker

let worker = null, inline = null, jobId = 0;
const jobs = new Map();

function startWorker() {
  try {
    worker = new Worker(new URL('worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const job = jobs.get(data.id);
      if (!job) return;
      jobs.delete(data.id);
      data.error ? job.reject(new Error(data.error)) : job.resolve(data.result);
    };
    worker.onerror = () => runInline();
  } catch {
    runInline();
  }
}

/** Fallback if the browser refuses the worker: same code on the main thread. */
async function runInline() {
  worker?.terminate();
  worker = null;
  const { handle } = await (inline ??= import('./worker.js'));
  for (const [id, job] of jobs) {
    jobs.delete(id);
    try { job.resolve(handle(job.message)); } catch (error) { job.reject(error); }
  }
}

function compute(message) {
  if (!worker) return (inline ??= import('./worker.js')).then(({ handle }) => handle(message));
  return new Promise((resolve, reject) => {
    const id = ++jobId;
    jobs.set(id, { message, resolve, reject });
    worker.postMessage({ id, ...message });
  });
}

// --------------------------------------------------------------- main run

async function run() {
  const token = ++runToken;
  const alive = () => token === runToken;
  show('progress');
  try {
    await collectEntries(alive);
    if (!alive()) return;
    if (!originalOrder.length) return showError('empty');
    dropOutdatedPins();
    await analysePosters(alive);
    if (!alive()) return;
    buildCells();
    show('workspace');
    await resort();
  } catch (error) {
    if (!alive()) return;
    if (error instanceof PageChangedError) showError('changed', error.detail);
    else if (error instanceof RateLimitError) showError('blocked');
    else showError('failed', error?.message ?? String(error));
  }
}

async function collectEntries(alive) {
  entries.clear(); features.clear(); posterUrls.clear();
  originalOrder = []; list = null;
  const seen = new Set();
  let path = init.basePath;
  for (let page = 1; path && !seen.has(path) && page <= MAX_PAGES; page++) {
    seen.add(path);
    setProgress(t('progressPages', page), null);
    const reply = await fetchPatiently(path);
    if (!alive()) return;
    if (reply.status !== 200) throw new LoadError(t('errorStatus', reply.status || reply.error || '?'));
    const parsed = parseListPage(reply.text);
    list ??= parsed.list;
    for (const entry of parsed.entries) {
      // Positions run through all pages. A gap means entries were missed.
      if (entry.index !== null && entry.index !== originalOrder.length) {
        throw new PageChangedError(`list position ${entry.index} where ${originalOrder.length} was expected`);
      }
      let id = entry.uid;
      for (let n = 2; entries.has(id); n++) id = `${entry.uid}#${n}`;
      entries.set(id, entry);
      originalOrder.push(id);
    }
    path = parsed.nextPath;
    if (path) await sleep(PAGE_PAUSE_MS);
  }
  $('list-name').textContent = list?.name ?? '';
}

// The poster a film shows in this list: the standard one or one the list owner picked.
const posterId = (entry) => `${entry.posterKey}:${entry.posterAlt}`;
const cacheKey = (entry, version = FEATURE_VERSION) =>
  `p${version}:${entry.uid}:${entry.posterKey}` + (entry.posterAlt ? `:${entry.posterAlt}` : '');

/**
 * A pin was a judgement about one particular poster. If the film shows a different
 * poster now, the pin is dropped and the sorting decides again.
 */
function dropOutdatedPins() {
  droppedPins = 0;
  for (const [id] of pins) {
    const entry = entries.get(id);
    if (!entry) continue; // not in the list right now; keep it in case the film comes back
    // Pins from before posters were recorded were all made on standard posters.
    const pinnedOn = pinPosters.get(id) ?? `${entry.posterKey}:`;
    if (pinnedOn === posterId(entry)) pinPosters.set(id, pinnedOn);
    else { pins.delete(id); pinPosters.delete(id); droppedPins++; }
  }
  // The same goes for a place chosen by hand: it suited the old poster.
  const outdated = [];
  for (const id of new Set(moves.flat().map((move) => move.id))) {
    const entry = entries.get(id);
    if (!entry) continue;
    const placedOn = movePosters.get(id) ?? `${entry.posterKey}:`;
    if (placedOn === posterId(entry)) movePosters.set(id, placedOn);
    else outdated.push(id);
  }
  forgetMoves(outdated);
  droppedMoves = outdated.length;
  if (droppedPins || droppedMoves) saveListState();
}

/** Takes the posters `ids` out of the manual moves, so that the sorting places them again. */
function forgetMoves(ids) {
  moves = withoutPosters(moves, ids);
  undone = withoutPosters(undone, ids);
  for (const id of ids) movePosters.delete(id);
}

async function analysePosters(alive) {
  const withPoster = originalOrder.filter((id) => entries.get(id).hasPoster);
  const keys = withPoster.map((id) => cacheKey(entries.get(id)));
  const cached = await chrome.storage.local.get(keys);
  // Values from an older way of analysing are useless, but the image address they came
  // with still saves the lookup at Letterboxd.
  const oldKeys = withPoster.map((id) => cacheKey(entries.get(id), FEATURE_VERSION - 1));
  const old = FEATURE_VERSION > 1 ? await chrome.storage.local.get(oldKeys) : {};
  const knownUrl = new Map();
  const queue = [];
  withPoster.forEach((id, i) => {
    const hit = cached[keys[i]];
    // The page itself may already show a different image than the remembered one.
    const shown = init.loaded[entries.get(id).uid];
    if (hit && Array.isArray(hit.f) && isPosterUrl(hit.u) && (!shown || shown === hit.u)) {
      features.set(id, hit.f);
      posterUrls.set(id, hit.u);
    } else {
      queue.push(id);
      const before = old[oldKeys[i]]?.u;
      if (isPosterUrl(before)) knownUrl.set(id, before);
    }
  });
  chrome.storage.local.remove(Object.keys(old)).catch(() => {});

  const total = withPoster.length;
  let done = total - queue.length;
  const report = () => setProgress(t('progressPosters', done, total), total ? done / total : 1);
  report();

  let toStore = {}, unsaved = 0, blocked = false;
  const flush = async () => {
    if (!unsaved) return;
    const batch = toStore;
    toStore = {}; unsaved = 0;
    try { await chrome.storage.local.set(batch); } catch { /* cache is optional */ }
  };

  const lane = async () => {
    while (queue.length && alive() && !blocked) {
      const id = queue.shift(), entry = entries.get(id);
      try {
        let url = init.loaded[entry.uid] ?? knownUrl.get(id);
        if (!url) {
          const reply = await fetchPatiently(posterInfoPath(entry.filmPath, entry.posterKey, entry.posterAlt));
          url = reply.status === 200 ? parsePosterInfo(reply.text) : null;
          await sleep(LOOKUP_PAUSE_MS);
        }
        if (url) {
          const request = { type: 'pixels', url, width: THUMB_WIDTH, height: THUMB_HEIGHT, crop: EDGE_CROP };
          let pixels = await chrome.runtime.sendMessage(request);
          if (pixels?.status === 429) {
            await sleep(RETRY_PAUSES_MS[0]);
            pixels = await chrome.runtime.sendMessage(request);
            if (pixels?.status === 429) throw new RateLimitError();
          }
          if (pixels?.ok) {
            const f = await compute({ type: 'features', rgb: pixels.rgb, width: pixels.width, height: pixels.height });
            features.set(id, f);
            posterUrls.set(id, url);
            toStore[cacheKey(entry)] = { u: url, f };
            if (++unsaved >= 20) await flush();
          }
        }
      } catch (error) {
        if (error instanceof RateLimitError || error instanceof PageChangedError) {
          blocked = error;
          break;
        }
        // Anything else only costs this one poster; it is shown as "no poster" and retried next time.
      }
      done++;
      if (alive()) report();
    }
  };
  await Promise.all(Array.from({ length: POSTER_PARALLEL }, lane));
  await flush();
  if (blocked) throw blocked;
}

// ------------------------------------------------------------- sorting, grid

let sortSeq = 0;

async function resort() {
  const seq = ++sortSeq;
  $('grid').classList.add('busy');
  const result = await compute({
    type: 'sort',
    items: originalOrder.map((id) => ({ id, features: features.get(id) ?? null, pin: pins.get(id) ?? null })),
    settings,
  });
  if (seq !== sortSeq) return false; // a newer request is already on its way
  ({ order: sortedOrder, info, counts } = result);
  colourOrder = sortedOrder;
  if (loaded) {
    // The file decides the order. Entries the list gained since then go to the end.
    const known = new Set(originalOrder), inFile = new Set(loaded.order);
    sortedOrder = [...loaded.order.filter((id) => known.has(id)), ...originalOrder.filter((id) => !inFile.has(id))];
  }
  // Posters placed by hand keep their place next to their neighbours.
  order = placed();
  render();
  return true;
}

function buildCells() {
  cells.clear();
  for (const id of originalOrder) {
    const entry = entries.get(id);
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.dataset.id = id;
    cell.draggable = true;
    cell.setAttribute('role', 'listitem');
    const url = posterUrls.get(id);
    if (url && features.has(id)) {
      const img = document.createElement('img');
      img.referrerPolicy = 'no-referrer';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = entry.title;
      img.src = url;
      const swatch = document.createElement('span');
      swatch.className = 'swatch';
      cell.append(img, swatch);
    } else {
      cell.classList.add('missing');
      const box = document.createElement('div');
      box.className = 'no-poster';
      const tag = document.createElement('b');
      tag.textContent = t('noPoster');
      box.append(tag, entry.title);
      cell.append(box);
    }
    cells.set(id, cell);
  }
}

function render() {
  const grid = $('grid');
  const fragment = document.createDocumentFragment();
  const movedIds = new Set(moves.flat().map((m) => m.id).filter((id) => cells.has(id)));
  order.forEach((id, i) => {
    const cell = cells.get(id), entry = entries.get(id);
    cell.title = `${i + 1}. ${entry.title}${entry.year ? ` (${entry.year})` : ''}`;
    const swatch = cell.querySelector('.swatch');
    if (swatch) swatch.style.background = info[id]?.swatch ?? 'transparent';
    cell.classList.toggle('moved', movedIds.has(id));
    cell.classList.toggle('selected', selected.has(id));
    if (pins.has(id)) cell.dataset.pin = pins.get(id);
    else delete cell.dataset.pin;
    cell.style.setProperty('--pin', huePinColour(pins.get(id)) ?? 'transparent');
    fragment.append(cell);
  });
  grid.replaceChildren(fragment);
  grid.classList.remove('busy');
  grid.classList.toggle('list-layout', listLayout && settings.columns > 0);
  grid.style.setProperty('--columns', settings.columns || 1);
  $('summary').textContent = t('summary', order.length, counts.colour, counts.neutral, counts.missing);
  $('manual-box').hidden = !moves.length && !undone.length;
  $('manual-text').textContent = t('manualKept', movedIds.size);
  $('undo').disabled = $('discard-moves').disabled = !moves.length;
  $('redo').disabled = !undone.length;
  renderGuide();
  $('pins-box').hidden = !pins.size && !droppedPins && !droppedMoves;
  $('pins-text').textContent = [
    pins.size ? t('pinsKept', pins.size) : '',
    droppedPins ? t('pinsDropped', droppedPins) : '',
    droppedMoves ? t('movesDropped', droppedMoves) : '',
  ].filter(Boolean).join(' ');
  $('clear-pins').hidden = !pins.size;
  $('loaded-box').hidden = !loaded;
  if (loaded) {
    $('loaded-text').textContent = [
      t('loadedFound', loaded.found, originalOrder.length),
      loaded.notInFile ? t('loadedNotInFile', loaded.notInFile) : '',
      loaded.notInList ? t('loadedNotInList', loaded.notInList) : '',
      t('loadedSliders'),
    ].filter(Boolean).join(' ');
  }
  renderSelection();
}

/** Removes every pin of this list; the sorting decides again for all posters. */
function clearPins() {
  pins.clear(); pinPosters.clear();
  droppedPins = 0;
  saveListState();
  resort();
}

/** Forgets what is remembered about the posters of this list and reads them all again. */
async function reloadPosters() {
  try { await chrome.storage.local.remove([...entries.values()].map((entry) => cacheKey(entry))); } catch { /* then the old values stay */ }
  init.loaded = {};
  run();
}

function unloadOrder() {
  loaded = null;
  moves = []; undone = [];
  saveListState();
  resort();
}

/** Display colour of a colour pin such as 'hue:blue'; undefined for any other pin. */
function huePinColour(pin) {
  const hue = HUE_PINS[String(pin).slice(4)];
  if (!String(pin).startsWith('hue:') || hue === undefined) return undefined;
  const angle = (hue * Math.PI) / 180;
  return rgbToHex(...oklabToRgb(0.72, 0.16 * Math.cos(angle), 0.16 * Math.sin(angle)));
}

/**
 * The strip beside the grid: the gradient the colour sorting aims for, row by row. It is
 * drawn from the sorting alone, so posters placed by hand or a loaded file do not bend it.
 */
function renderGuide() {
  const grid = $('grid'), strip = $('guide'), first = grid.firstElementChild;
  const ids = colourOrder.filter((id) => info[id]?.guide);
  strip.hidden = !showGuide || !first || !ids.length || $('workspace').hidden;
  if (strip.hidden) return;
  const style = getComputedStyle(grid);
  const columns = style.gridTemplateColumns.split(' ').length || 1;
  const rowHeight = first.offsetHeight + (parseFloat(style.rowGap) || 0);
  const stops = [];
  for (let row = 0; row * columns < ids.length; row++) {
    const lab = [0, 0, 0], inRow = ids.slice(row * columns, (row + 1) * columns);
    for (const id of inRow) for (let i = 0; i < 3; i++) lab[i] += info[id].guide[i] / inRow.length;
    stops.push(`${rgbToHex(...oklabToRgb(...lab))} ${Math.round((row + 0.5) * rowHeight)}px`);
  }
  strip.style.left = `${Math.max(6, first.offsetLeft - 16)}px`; // right beside the posters, also when they are centred
  strip.style.top = `${grid.offsetTop}px`;
  strip.style.height = `${Math.ceil(ids.length / columns) * rowHeight}px`;
  strip.style.background = stops.length > 1 ? `linear-gradient(to bottom, ${stops.join(', ')})` : stops[0].split(' ')[0];
}

// Tips: small notes above the selection bar. Several can show at once; they stack in the
// order they came up, so a new one is noticed. Some stay a few seconds, others as long as
// what they are about lasts (a selection, a drag).
const timedTips = new Map(); // key -> timer that takes the tip away again
let dragging = false;

function showTip(key, forMs) {
  clearTimeout(timedTips.get(key));
  timedTips.set(key, setTimeout(() => { timedTips.delete(key); renderTips(); }, forMs));
  renderTips();
}

function renderTips() {
  const want = [];
  if (showTips && !$('workspace').hidden) {
    // Until dismissed: the preview can show the grid of the Letterboxd page.
    if (gridTip && !listLayout) want.push('tipGrid');
    want.push(...timedTips.keys());
    if (selected.size) want.push(selected.size > 1 ? 'tipMany' : 'pinHint');
    if (dragging) want.push('tipDrop');
  }
  const box = $('tips');
  for (const el of [...box.children]) if (!want.includes(el.dataset.key)) el.remove();
  for (const key of want) {
    if ([...box.children].some((el) => el.dataset.key === key)) continue;
    const tip = document.createElement('p');
    tip.className = 'tip';
    tip.dataset.key = key;
    tip.append(tipText(key));
    if (key === 'tipGrid') tip.append(tipButton('tipGridAction', setUpGrid), tipButton('tipDismiss', dismissGridTip, 'quiet'));
    box.append(tip);
  }
  // The grid tip names the number of posters per row, which may have changed meanwhile.
  const grid = [...box.children].find((el) => el.dataset.key === 'tipGrid');
  if (grid) grid.firstChild.textContent = tipText('tipGrid');
}

const tipText = (key) => (key === 'tipGrid' ? t(key, settings.columns || init.columns || DEFAULT_SETTINGS.columns) : t(key));

function tipButton(label, action, className = '') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = t(label);
  button.addEventListener('click', action);
  return button;
}

/** "Set it up": switches the preview to the grid of the list page and shows where its width is set. */
function setUpGrid() {
  listLayout = true;
  if (!settings.columns) settings.columns = init.columns || DEFAULT_SETTINGS.columns;
  settingsChanged({ sort: false });
  render();
  const row = $('columns-row');
  row.scrollIntoView({ block: 'center' });
  row.classList.remove('pointed');
  void row.offsetWidth;
  row.classList.add('pointed');
}

function dismissGridTip() {
  gridTip = false;
  saveSettings();
  renderTips();
}

/**
 * Counts what the user changed since the overlay opened: moves, pins, settings. After a
 * few of them a tip points to the button that takes the order to Letterboxd.
 */
function didChange(kind) {
  changes++;
  if (kind === 'move') showTip('tipUndo', 6000);
  if (changes >= READY_AFTER) showTip('tipReady', 8000);
}

function renderSelection() {
  for (const [id, cell] of cells) cell.classList.toggle('selected', selected.has(id));
  $('selection-bar').hidden = !selected.size;
  renderTips();
  $('selection-text').textContent = t('selectedCount', selected.size);
  const chosen = new Set([...selected].map((id) => pins.get(id) ?? 'auto'));
  for (const button of document.querySelectorAll('[data-pin]')) {
    button.setAttribute('aria-pressed', String(chosen.size === 1 && chosen.has(button.dataset.pin)));
  }
}

function select(id, { toggle = false, range = false } = {}) {
  if (range && anchor && order.includes(anchor)) {
    const a = order.indexOf(anchor), b = order.indexOf(id);
    if (!toggle) selected.clear();
    for (const other of order.slice(Math.min(a, b), Math.max(a, b) + 1)) selected.add(other);
  } else if (toggle) {
    selected.has(id) ? selected.delete(id) : selected.add(id);
    anchor = id;
  } else {
    const only = selected.size === 1 && selected.has(id);
    selected.clear();
    if (!only) selected.add(id);
    anchor = id;
  }
  renderSelection();
}

function clearSelection() {
  selected.clear();
  renderSelection();
}

/** Pins the selected posters to a block ('auto' lets the sorting decide again) and sorts anew. */
async function pinSelection(pin) {
  const changed = [];
  for (const id of selected) {
    if (!features.has(id)) continue; // without an image there is nothing to sort
    if (PINS.includes(pin)) { pins.set(id, pin); pinPosters.set(id, posterId(entries.get(id))); }
    else { pins.delete(id); pinPosters.delete(id); }
    changed.push(id);
  }
  // A pin is the newer wish: where the poster was dragged to before no longer holds it.
  forgetMoves(changed);
  saveListState();
  if (changed.length) didChange('pin');
  if (!(await resort()) || !loaded || !changed.length) return;
  // An order from a file is not sorted anew. There a pin moves the poster next to the
  // neighbours the colour sorting gives it, as one step that can be undone.
  const picked = new Set(changed);
  const step = colourOrder.filter((id) => picked.has(id)).map((id) => describeMove(colourOrder, id));
  moves = [...moves, step];
  for (const id of changed) movePosters.set(id, posterId(entries.get(id)));
  undone = [];
  order = placed();
  saveListState();
  render();
}

// ------------------------------------------------------------ drag and drop

let dragId = null, dragIds = [];
let dropAt = null; // {id, after}: where the dragged posters would land right now
const SCROLL_EDGE = 70, SCROLL_STEP = 14; // dragging near the top or bottom edge scrolls the grid

function clearMarker() {
  dropAt = null;
  $('drop-line').hidden = true;
}

/**
 * The gap between two posters that is closest to the pointer. Works anywhere over the
 * grid, also between posters and in the empty space after the last one, so a drop
 * never misses.
 */
function nearestGap(x, y) {
  const dragged = new Set(dragIds);
  let best = null, bestScore = Infinity;
  for (const id of order) {
    if (dragged.has(id)) continue;
    const box = cells.get(id).getBoundingClientRect();
    const dy = y < box.top ? box.top - y : y > box.bottom ? y - box.bottom : 0;
    const centre = box.left + box.width / 2;
    const score = dy * 1000 + Math.abs(x - centre); // the row first, then the poster in it
    if (score < bestScore) { bestScore = score; best = { id, after: x > centre, box }; }
  }
  return best;
}

function showMarker(gap) {
  const wrap = $('grid-wrap'), line = $('drop-line'), frame = wrap.getBoundingClientRect();
  const space = parseFloat(getComputedStyle($('grid')).columnGap) || 0;
  const x = (gap.after ? gap.box.right + space / 2 : gap.box.left - space / 2) - frame.left + wrap.scrollLeft;
  line.style.left = `${x}px`;
  line.style.top = `${gap.box.top - frame.top + wrap.scrollTop}px`;
  line.style.height = `${gap.box.height}px`;
  line.hidden = false;
  dropAt = { id: gap.id, after: gap.after };
}

/** Lets the posters that were just placed light up briefly and brings them into view. */
function flash(ids) {
  const landed = ids.map((id) => cells.get(id)).filter(Boolean);
  landed[0]?.scrollIntoView({ block: 'nearest' });
  for (const cell of landed) {
    cell.classList.remove('landed');
    void cell.offsetWidth; // restarts the animation if it is still running
    cell.classList.add('landed');
    cell.addEventListener('animationend', () => cell.classList.remove('landed'), { once: true });
  }
}

function bindDragAndDrop() {
  const grid = $('grid');
  const wrap = $('grid-wrap');
  grid.addEventListener('click', (event) => {
    const cell = event.target.closest?.('.cell');
    if (cell) select(cell.dataset.id, { toggle: event.ctrlKey || event.metaKey, range: event.shiftKey });
  });
  // Right-click: select the poster, so that the bar with the pin buttons shows up.
  grid.addEventListener('contextmenu', (event) => {
    const cell = event.target.closest?.('.cell');
    if (!cell) return;
    event.preventDefault();
    if (!selected.has(cell.dataset.id)) select(cell.dataset.id);
  });
  grid.addEventListener('dragstart', (event) => {
    const cell = event.target.closest?.('.cell');
    if (!cell) return;
    dragId = cell.dataset.id;
    // Dragging a selected poster takes the whole selection along.
    dragIds = selected.has(dragId) ? order.filter((id) => selected.has(id)) : [dragId];
    for (const id of dragIds) cells.get(id)?.classList.add('dragging');
    wrap.classList.add('dragging-active');
    dragging = true;
    renderTips();
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', dragIds.map((id) => entries.get(id).title).join('\n'));
  });
  // Dropping works over the whole grid area, not only exactly on a poster.
  wrap.addEventListener('dragover', (event) => {
    if (!dragId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const frame = wrap.getBoundingClientRect();
    if (event.clientY < frame.top + SCROLL_EDGE) wrap.scrollTop -= SCROLL_STEP;
    else if (event.clientY > frame.bottom - SCROLL_EDGE) wrap.scrollTop += SCROLL_STEP;
    const gap = nearestGap(event.clientX, event.clientY);
    if (gap) showMarker(gap);
    else clearMarker();
  });
  wrap.addEventListener('dragleave', (event) => {
    if (!wrap.contains(event.relatedTarget)) clearMarker(); // left the grid: a drop there does nothing
  });
  wrap.addEventListener('drop', (event) => {
    event.preventDefault();
    const target = dropAt;
    clearMarker();
    if (!dragId || !target) return;
    const result = moveGroup(order, dragIds, target.id, target.after);
    if (!result.group.length) return;
    const stayed = result.order.every((id, i) => id === order[i]);
    order = result.order;
    if (!stayed) {
      moves = [...moves, describeGroup(order, result.group)];
      for (const id of result.group) movePosters.set(id, posterId(entries.get(id)));
      undone = [];
      saveListState();
      justMoved = true;
    }
    render();
    flash(result.group);
  });
  grid.addEventListener('dragend', () => {
    clearMarker();
    for (const id of dragIds) cells.get(id)?.classList.remove('dragging');
    wrap.classList.remove('dragging-active');
    dragging = false;
    if (justMoved) didChange('move'); else renderTips();
    justMoved = false;
    dragId = null;
    dragIds = [];
  });
}

// ---------------------------------------------------------------- controls

const RANGES = ['startHue', 'steps', 'smoothing', 'minColor', 'whiteBackground', 'darkMinColor', 'minValue', 'minSaturation'];
const SELECTS = ['neutrals', 'neutralOrder'];
const CHECKS = ['reverse', 'gridAware', 'accents'];
let sortTimer = 0, saveTimer = 0;
const resetButtons = new Map(); // setting -> its reset button

function syncControls() {
  for (const id of RANGES) {
    const input = $(id), percent = 'percent' in input.dataset;
    input.value = percent ? Math.round(settings[id] * 100) : settings[id];
    const output = document.querySelector(`output[for="${id}"]`);
    if (output) output.textContent = percent ? `${input.value} %` : Number(input.value) === 0 ? t('off') : input.value;
  }
  for (const id of SELECTS) $(id).value = settings[id];
  // The small reset button of a control only shows while its value differs from the default.
  for (const [id, button] of resetButtons) button.hidden = settings[id] === DEFAULT_SETTINGS[id];
  for (const id of CHECKS) $(id).checked = settings[id];
  $('columns').value = settings.columns || '';
  $('listLayout').checked = listLayout;
  // The label names the number that is set, so it is clear what the preview will use.
  $('listLayout-text').textContent = settings.columns ? t('listLayoutN', settings.columns) : t('listLayout');
  $('showGuide').checked = showGuide;
  $('showTips').checked = showTips;
  $('showSearch').checked = showSearch;
  $('drag-tip').hidden = !showTips;
  $('gridAware').disabled = $('listLayout').disabled = !settings.columns;
  // A folded group still says when one of its values is not the default.
  for (const fold of FOLDS) {
    const changed = [...fold.querySelectorAll('input[id], select[id]')]
      .some((el) => el.id in DEFAULT_SETTINGS && settings[el.id] !== DEFAULT_SETTINGS[el.id]);
    fold.querySelector('.changed').hidden = !changed;
  }
}

/** Turns the list around, including the posters placed by hand. Posters without image stay last. */
function mirrorOrder() {
  const isPlaced = (id) => info[id]?.group !== 'missing';
  sortedOrder = [...sortedOrder.filter(isPlaced).reverse(), ...sortedOrder.filter((id) => !isPlaced(id))];
  colourOrder = sortedOrder;
  moves = moves.map(mirrorMoves);
  undone = undone.map(mirrorMoves);
  order = placed();
  saveListState();
  render();
}

function undoMove() {
  if (!moves.length) return;
  undone.push(moves.pop());
  order = placed();
  saveListState();
  render();
}

function redoMove() {
  if (!undone.length) return;
  moves = [...moves, undone.pop()];
  order = placed();
  saveListState();
  render();
}

function discardMoves() {
  undone = moves.slice().reverse().concat(undone); // each one can still be brought back with redo
  moves = [];
  order = sortedOrder.slice();
  saveListState();
  render();
}

function settingsChanged({ sort = true } = {}) {
  settings = normaliseSettings(settings);
  syncControls();
  clearTimeout(sortTimer);
  if (sort) {
    sortTimer = setTimeout(resort, 60);
    // One change per setting that came to rest, however far a slider was dragged.
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => didChange('setting'), 800);
  }
  saveSettings();
}

function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeSettings, 400);
}

function writeSettings() {
  clearTimeout(saveTimer);
  const open = FOLDS.filter((fold) => fold.open).map((fold) => fold.id);
  return chrome.storage.local.set({ [SETTINGS_KEY]: { ...settings, listLayout, showGuide, showTips, showSearch, gridTip, open } })
    .catch(() => {});
}

/**
 * Writes what is still waiting to be saved. Saving is delayed a little while sliders move;
 * without this, a change made right before the overlay goes away would be lost.
 */
function flushSaves() {
  return Promise.race([Promise.all([writeSettings(), writeListState()]), sleep(1500)]);
}

function bindControls() {
  // Hue slider track in the same colour space the sorting uses.
  const stops = Array.from({ length: 13 }, (_, i) => {
    const angle = (i * 30 * Math.PI) / 180;
    return rgbToHex(...oklabToRgb(0.72, 0.16 * Math.cos(angle), 0.16 * Math.sin(angle)));
  });
  $('startHue').style.background = `linear-gradient(90deg, ${stops.join(', ')})`;

  for (const id of RANGES) {
    $(id).addEventListener('input', (event) => {
      const value = Number(event.target.value);
      settings[id] = 'percent' in event.target.dataset ? value / 100 : value;
      settingsChanged();
      // The start colour only opens the list when black, white and grey come after the colours.
      if (id === 'startHue' && settings.neutrals !== 'end') showTip('tipStart', 9000);
    });
  }
  for (const id of SELECTS) {
    $(id).addEventListener('change', (event) => {
      const before = settings[id];
      settings[id] = event.target.value;
      // White first / black first only turns a split list around. Doing that on the
      // spot keeps posters that were moved by hand where they were put.
      if (id === 'neutralOrder' && settings.neutrals === 'split' && before !== settings[id] && order.length && !loaded) {
        mirrorOrder();
        settingsChanged({ sort: false });
      } else settingsChanged();
    });
  }
  for (const id of [...RANGES, ...SELECTS]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'reset-one';
    button.textContent = '\u21ba';
    button.title = button.ariaLabel = t('resetOne');
    button.addEventListener('click', (event) => {
      event.preventDefault();
      settings[id] = DEFAULT_SETTINGS[id];
      settingsChanged();
    });
    $(id).closest('.control').querySelector('.label').append(button);
    resetButtons.set(id, button);
  }
  for (const id of CHECKS) $(id).addEventListener('change', (event) => { settings[id] = event.target.checked; settingsChanged(); });
  for (const fold of FOLDS) fold.addEventListener('toggle', saveSettings);
  // The number of columns only matters for the sorting while "match above and below" is on.
  $('columns').addEventListener('change', (event) => {
    settings.columns = Number(event.target.value) || 0;
    settingsChanged({ sort: settings.gridAware });
    render();
  });
  // Pure display option: never sorts.
  $('showGuide').addEventListener('change', (event) => {
    showGuide = event.target.checked;
    settingsChanged({ sort: false });
    renderGuide();
  });
  new ResizeObserver(renderGuide).observe($('grid'));
  // The search field lives on the Letterboxd page; it follows the stored setting.
  $('showSearch').addEventListener('change', (event) => {
    showSearch = event.target.checked;
    settingsChanged({ sort: false });
  });
  $('showTips').addEventListener('change', (event) => {
    showTips = event.target.checked;
    settingsChanged({ sort: false });
    renderSelection();
  });
  $('listLayout').addEventListener('change', (event) => {
    listLayout = event.target.checked;
    settingsChanged({ sort: false });
    render();
  });
  $('undo').addEventListener('click', undoMove);
  $('redo').addEventListener('click', redoMove);
  $('discard-moves').addEventListener('click', discardMoves);
  for (const name of Object.keys(HUE_PINS)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pin-hue';
    button.dataset.pin = `hue:${name}`;
    button.style.background = huePinColour(button.dataset.pin);
    button.title = button.ariaLabel = t(`pin_${name}`);
    $('pin-hues').append(button);
  }
  for (const button of document.querySelectorAll('[data-pin]')) {
    button.addEventListener('click', () => pinSelection(button.dataset.pin));
  }
  $('clear-selection').addEventListener('click', clearSelection);
  $('unload-order').addEventListener('click', unloadOrder);
  $('clear-pins').addEventListener('click', clearPins);
  $('reload-posters').addEventListener('click', reloadPosters);
  document.addEventListener('keydown', (event) => {
    if ($('intro').open) return; // the dialog handles its own keys
    if (event.key === 'Escape' && selected.size) return clearSelection();
    if (!(event.ctrlKey || event.metaKey) || event.altKey || $('workspace').hidden) return;
    if (event.target.matches?.('input[type=number]')) return; // there Ctrl+Z belongs to the typed number
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) undoMove();
    else if (key === 'y' || (key === 'z' && event.shiftKey)) redoMove();
    else return;
    event.preventDefault();
  });
  // Resetting asks once more, in the button itself; the question goes away again by itself.
  let resetArmed = null;
  const disarmReset = () => { clearTimeout(resetArmed); resetArmed = null; $('reset').textContent = t('reset'); };
  $('reset').addEventListener('click', () => {
    if (!resetArmed) {
      $('reset').textContent = t('resetConfirm');
      resetArmed = setTimeout(disarmReset, 4000);
      return;
    }
    disarmReset();
    settings = { ...DEFAULT_SETTINGS, columns: init.columns || DEFAULT_SETTINGS.columns };
    settingsChanged();
  });
  $('reset').addEventListener('blur', disarmReset);

  $('help').addEventListener('click', () => $('intro').showModal());
  $('intro').addEventListener('close', () => {
    if ($('intro').returnValue === 'never') chrome.storage.local.set({ seenIntro: true }).catch(() => {});
  });
  $('close').addEventListener('click', closeOverlay);
  $('error-close').addEventListener('click', closeOverlay);
  $('cancel').addEventListener('click', closeOverlay);
  $('retry').addEventListener('click', run);
  $('apply-editor').addEventListener('click', applyInEditor);
  $('download-sorted').addEventListener('click', () => downloadOrder(order, 'sorted'));
  bindDragAndDrop();
  syncControls();
}

async function closeOverlay() {
  runToken++; // stops a run in progress; finished posters stay cached
  await flushSaves();
  port?.postMessage({ type: 'close' });
}

// ------------------------------------------------- hand over to the editor

/**
 * Sends the previewed order to Letterboxd's own list editor as a series of moves. The
 * entries stay the same ones, so notes and posters chosen for them are kept. The editor
 * shows the result as unsaved; the owner checks it and clicks Save there.
 */
async function applyInEditor() {
  const note = $('apply-note');
  const say = (key) => { note.textContent = t(key); note.hidden = false; };
  const present = order.filter((id) => entries.has(id));
  if (present.length !== originalOrder.length) return say('applyFailed');
  const steps = movesBetween(originalOrder, present);
  if (!steps.length) return say('applyNothing');
  $('apply-editor').disabled = true;
  // What was arranged by hand is written down first: the page is about to change.
  await flushSaves();
  port.postMessage({ type: 'apply', moves: steps, count: originalOrder.length });
}

function applyAnswered(answer) {
  if (answer.ok) return; // the list page is on its way to the editor
  $('apply-editor').disabled = false;
  $('apply-note').textContent = t(answer.error === 'not-owner' ? 'applyNotOwner' : 'applyFailed');
  $('apply-note').hidden = false;
}

// ---------------------------------------------------------------- download

function downloadOrder(ids, suffix) {
  const files = buildImportCsv(ids.map((id) => entries.get(id)));
  const names = csvFileNames(`${init.slug}-${suffix}`, files.length);
  files.forEach((text, i) => setTimeout(() => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = names[i];
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 20_000);
  }, i * 500));
  $('split-note').hidden = files.length < 2;
  $('split-note').textContent = files.length < 2 ? '' : t('splitNote', files.length);
}

// ------------------------------------------------------------------ stages

function show(stage) {
  for (const id of ['progress', 'error', 'workspace']) $(id).hidden = id !== stage;
  if (stage !== 'workspace') return;
  const own = Boolean(list?.canUpdate && list.editPath);
  for (const id of ['apply-owner', 'apply-save']) $(id).hidden = !own;
  $('apply-download').hidden = own;
  $('apply-foreign').hidden = own;
}

function setProgress(text, fraction) {
  $('progress-text').textContent = text;
  $('progress-fill').style.width = fraction === null ? '8%' : `${Math.round(fraction * 100)}%`;
  const bar = $('progress-fill').parentElement;
  if (fraction === null) bar.removeAttribute('aria-valuenow');
  else bar.setAttribute('aria-valuenow', Math.round(fraction * 100));
}

function showError(kind, detail = '') {
  const texts = {
    changed: ['errorChangedTitle', 'errorChangedText'],
    blocked: ['errorBlockedTitle', 'errorBlockedText'],
    empty: ['errorEmptyTitle', 'errorEmptyText'],
    failed: ['errorFailedTitle', 'errorFailedText'],
  }[kind];
  $('error-title').textContent = t(texts[0]);
  $('error-text').textContent = t(texts[1]);
  $('error-detail').textContent = detail;
  const link = $('error-link');
  link.hidden = kind === 'blocked';
  link.href = ISSUES_URL;
  $('retry').hidden = kind === 'changed' || kind === 'empty';
  show('error');
}
