// A search field in the sidebar of a Letterboxd list page: finds films of this list by
// title or year, on every page of the list. The other pages are only read once the
// field is used, one after the other with a pause, like "Sort by colour" does it.
import { LIST, LIVE, LIST_PAGE_PATH, ISSUES_URL } from '../shared/selectors.js';
import { parseListPage, PageChangedError } from '../shared/parse.js';
import { searchFilms } from '../shared/search.js';

const SETTINGS_KEY = 'settings2'; // the same key the overlay stores its settings under
const PAGE_PAUSE_MS = 700; // between two list pages
const MAX_PAGES = 300;
const INDEX_MINUTES = 5; // how long the titles read from the other pages are reused
const MAX_RESULTS = 8;
const FIND_KEY = 'rainbowxd-find'; // film to point out after going to another page
export const indexKey = (basePath) => `rainbowxd-index:${basePath}`;

const t = (key, ...subs) => chrome.i18n.getMessage(key, subs.map(String)) || key;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class BlockedError extends Error {}

export async function addSearch(basePath) {
  if (document.getElementById('rainbowxd-search')) return;
  // Below the tags if the list has any, otherwise below the panel with the list actions.
  const anchor = document.querySelector(LIVE.tags)?.closest('section') ?? document.querySelector(LIVE.panel);
  if (!anchor) return console.warn('Rainbowxd: no place for the search field found on this page.');

  const host = document.createElement('section');
  host.id = 'rainbowxd-search';
  host.style.cssText = 'display:block;margin:28px 0 20px;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `
    <style>
      :host { font-size: 13px; line-height: 1.4; color: #99aabb; }
      h3 { margin: 0 0 10px; padding-bottom: 5px; border-bottom: 1px solid #445566; font: inherit; font-size: 13px;
        font-weight: 400; letter-spacing: .075em; text-transform: uppercase; color: #99aabb; }
      input { box-sizing: border-box; width: 100%; padding: 7px 12px; border: 0; border-radius: 999px; font: inherit;
        background: #2c3440; color: #ddeeff; outline: 0; transition: background-color .12s, color .12s; }
      input::placeholder { color: #778899; }
      input:focus { background: #fff; color: #14181c; }
      p { margin: 8px 2px 0; font-size: 12px; }
      p a { color: #ddeeff; }
      ol { list-style: none; margin: 8px 0 0; padding: 0; }
      li a { display: block; padding: 6px 10px; border-radius: 4px; color: #ddeeff; text-decoration: none; }
      li a:hover, li a:focus-visible { background: #2c3440; color: #fff; outline: 0; }
      li small { display: block; font-size: 11px; color: #778899; }
      li a.here small { color: #f4d35e; }
    </style>
    <h3></h3>
    <input type="search" autocomplete="off" spellcheck="false">
    <p hidden role="status"></p>
    <ol></ol>`;
  const input = root.querySelector('input'), status = root.querySelector('p'), results = root.querySelector('ol');
  root.querySelector('h3').textContent = t('searchTitle');
  input.placeholder = t('searchPlaceholder');
  input.setAttribute('aria-label', t('searchTitle'));

  // Marks on the posters of the page itself; they live outside the shadow root.
  const style = document.createElement('style');
  style.textContent = `
    ${LIVE.entry}.rainbowxd-dim { opacity: .15; transition: opacity .15s; }
    ${LIVE.entry}.rainbowxd-hit { outline: 3px solid #f4d35e; outline-offset: 2px; border-radius: 4px; }`;
  document.head.append(style);

  // The field can be switched off in the overlay; that takes effect at once.
  const show = (stored) => {
    const off = stored?.showSearch === false;
    host.style.display = off ? 'none' : 'block';
    if (off) mark('');
  };
  show((await chrome.storage.local.get(SETTINGS_KEY).catch(() => ({})))[SETTINGS_KEY]);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[SETTINGS_KEY]) show(changes[SETTINGS_KEY].newValue);
  });
  anchor.insertAdjacentElement('afterend', host);

  const pageNow = LIST_PAGE_PATH.test(location.pathname) ? Number(/\/page\/(\d+)\/$/.exec(location.pathname)?.[1] ?? 1) : null;
  let index = null, loading = null;

  /** The films on the page that is open, read from the page itself. */
  function pageFilms() {
    const films = [];
    for (const el of document.querySelectorAll(LIVE.entry)) {
      const poster = el.querySelector(LIVE.poster);
      if (!poster) continue;
      try {
        const uid = JSON.parse(poster.getAttribute(LIST.identifier) ?? '{}').uid;
        const name = poster.getAttribute(LIST.name) ?? '';
        const withYear = /^(.*) \((\d{4})\)$/s.exec(name);
        if (uid) films.push({ uid, el, title: withYear ? withYear[1] : name, year: withYear ? withYear[2] : '' });
      } catch { /* a poster that cannot be read is simply not marked */ }
    }
    return films;
  }

  /** Dims the posters on this page that do not match. An empty query clears the marks. */
  function mark(query) {
    const films = pageFilms();
    const hits = new Set(searchFilms(films, query, Infinity).matches);
    for (const film of films) film.el.classList.toggle('rainbowxd-dim', Boolean(query.trim()) && !hits.has(film));
  }

  function pointOut(uid) {
    const film = pageFilms().find((entry) => entry.uid === uid);
    if (!film) return false;
    film.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    film.el.classList.add('rainbowxd-hit');
    setTimeout(() => film.el.classList.remove('rainbowxd-hit'), 4000);
    return true;
  }

  /** Titles of the whole list: from this tab's memory if fresh, otherwise read page by page. */
  async function readIndex() {
    try {
      const kept = JSON.parse(sessionStorage.getItem(indexKey(basePath)) ?? 'null');
      if (kept && Date.now() - kept.at < INDEX_MINUTES * 60_000 && Array.isArray(kept.films)) return kept.films;
    } catch { /* read anew */ }
    const films = [];
    let path = basePath;
    for (let page = 1; path && page <= MAX_PAGES; page++) {
      say(t('searchLoading', page));
      const response = await fetch(path, { credentials: 'same-origin', redirect: 'follow' });
      if (response.status === 403 || response.status === 429) throw new BlockedError();
      if (!response.ok) throw new Error(`status ${response.status}`);
      const { entries, nextPath } = parseListPage(await response.text());
      for (const entry of entries) films.push({ uid: entry.uid, title: entry.title, year: entry.year, page, no: films.length + 1 });
      path = nextPath?.startsWith(basePath) ? nextPath : null;
      if (path) await sleep(PAGE_PAUSE_MS);
    }
    try { sessionStorage.setItem(indexKey(basePath), JSON.stringify({ at: Date.now(), films })); } catch { /* not kept */ }
    return films;
  }

  function say(text, link = false) {
    status.textContent = text;
    if (link) {
      const a = document.createElement('a');
      a.href = ISSUES_URL; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = t('reportIssue');
      status.append(' ', a);
    }
    status.hidden = !text;
  }

  function ensureIndex() {
    loading ??= readIndex().then((films) => { index = films; say(''); render(); }, (error) => {
      loading = null; // the next try starts over
      if (error instanceof BlockedError) say(t('searchBlocked'));
      else if (error instanceof PageChangedError) say(t('errorChangedTitle') + '.', true);
      else say(t('searchFailed'));
    });
  }

  function render() {
    const query = input.value;
    mark(query);
    results.replaceChildren();
    if (!index || !query.trim()) return index && say('');
    const { matches, total } = searchFilms(index, query, MAX_RESULTS);
    for (const film of matches) {
      const here = film.page === pageNow;
      const link = document.createElement('a');
      link.href = film.page === 1 ? basePath : `${basePath}page/${film.page}/`;
      link.classList.toggle('here', here);
      const small = document.createElement('small');
      small.textContent = here ? t('searchHere', film.no) : t('searchPosition', film.no, film.page);
      link.append(film.year ? `${film.title} (${film.year})` : film.title, small);
      link.addEventListener('click', (event) => {
        if (here && pointOut(film.uid)) return event.preventDefault();
        try { sessionStorage.setItem(FIND_KEY, film.uid); } catch { /* the page still opens */ }
      });
      const item = document.createElement('li');
      item.append(link);
      results.append(item);
    }
    say(!total ? t('searchNone') : total > matches.length ? t('searchMore', total - matches.length) : '');
  }

  input.addEventListener('focus', ensureIndex);
  input.addEventListener('input', () => { ensureIndex(); render(); });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') results.querySelector('a')?.click();
    else if (event.key === 'Escape') { input.value = ''; render(); }
    event.stopPropagation(); // the page has its own single-key shortcuts
  });
  input.addEventListener('keyup', (event) => event.stopPropagation());
  input.addEventListener('keypress', (event) => event.stopPropagation());

  // Arrived here through a search result: show which film was meant.
  try {
    const wanted = sessionStorage.getItem(FIND_KEY);
    sessionStorage.removeItem(FIND_KEY);
    if (wanted) setTimeout(() => pointOut(wanted), 400);
  } catch { /* nothing to point out */ }
}
