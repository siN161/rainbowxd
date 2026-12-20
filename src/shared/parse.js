// Reads list pages from their HTML text. Works on plain strings, so the same code
// runs in the extension and in the Node tests.
import { LIST, LIST_PAGE_PATH, FILM_PATH, SHORT_ID, SHORT_LINK_PREFIX, SITE_ORIGIN, POSTER_URL_PREFIX } from './selectors.js';

/** Thrown when a page does not look the way this extension expects. */
export class PageChangedError extends Error {
  constructor(detail) {
    super(`Unexpected Letterboxd page structure: ${detail}`);
    this.name = 'PageChangedError';
    this.detail = detail;
  }
}

const ENTITIES = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: '\u00a0' };

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === '#') {
      const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Returns the complete opening tag that starts at `start`; a ">" inside quotes does not end it. */
function readTag(html, start) {
  let quote = null;
  for (let i = start + 1; i < html.length; i++) {
    const ch = html[i];
    if (quote) { if (ch === quote) quote = null; }
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '>') return html.slice(start, i + 1);
  }
  return html.slice(start);
}

function readAttributes(tag) {
  const attrs = {};
  const re = /\s([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(tag))) attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  return attrs;
}

/** All opening tags with one of the given names, in document order. */
function* openingTags(html, names) {
  const re = new RegExp(`<(${names.join('|')})(?=[\\s>])`, 'gi');
  let m;
  while ((m = re.exec(html))) {
    const tag = readTag(html, m.index);
    yield { name: m[1].toLowerCase(), attrs: readAttributes(tag) };
    re.lastIndex = m.index + tag.length;
  }
}

const hasClass = (attrs, name) => (attrs.class ?? '').split(/\s+/).includes(name);

function parseJson(text, what) {
  try {
    const value = JSON.parse(text);
    if (value && typeof value === 'object') return value;
  } catch { /* handled below */ }
  throw new PageChangedError(`${what} is not valid JSON`);
}

/**
 * @returns {{
 *   entries: {uid: string, lid: string, entryId: string, index: number|null, title: string, year: string,
 *             filmPath: string, uri: string, hasPoster: boolean, posterKey: string, posterAlt: string}[],
 *   nextPath: string|null,
 *   list: {name: string, owner: string, canUpdate: boolean, editPath: string|null}
 * }}
 */
export function parseListPage(html) {
  const entries = [];
  let pendingEntryId = null, entryTags = 0, otherTags = 0, nextPath = null, list = null;

  for (const { name, attrs } of openingTags(html, [LIST.entryTag, LIST.posterTag, LIST.nextTag, LIST.panelTag])) {
    if (name === LIST.entryTag && hasClass(attrs, LIST.entryClass)) {
      // The same element class is used elsewhere on the page (seen logged in); only
      // elements that carry a list entry id are entries of this list.
      const id = attrs[LIST.entryId] ?? '';
      pendingEntryId = id.startsWith(LIST.entryIdPrefix) ? id : null;
      if (pendingEntryId !== null) entryTags++;
      else otherTags++;
    }
    else if (name === LIST.posterTag && attrs[LIST.posterMarker[0]] === LIST.posterMarker[1] && pendingEntryId !== null) {
      entries.push(readEntry(attrs, pendingEntryId));
      pendingEntryId = null;
    } else if (name === LIST.nextTag && hasClass(attrs, LIST.nextClass) && LIST_PAGE_PATH.test(attrs.href ?? '')) {
      nextPath = attrs.href;
    } else if (name === LIST.panelTag && attrs.id === LIST.panelId) {
      const edit = attrs[LIST.panelEditUrl] ?? '';
      list = {
        name: attrs[LIST.panelName] ?? '',
        owner: attrs[LIST.panelOwner] ?? '',
        canUpdate: attrs[LIST.panelCanUpdate] === 'true',
        editPath: /^\/[^/]+\/list\/[^/]+\/edit\/$/.test(edit) ? edit : null,
      };
    }
  }

  if (!list) throw new PageChangedError('list panel not found');
  // A list may be empty, but entries without readable poster data mean the markup changed.
  if (entries.length !== entryTags || (!entries.length && otherTags)) {
    throw new PageChangedError(`list entries without poster data (${entryTags} entries, ${entries.length} readable, ${otherTags} other)`);
  }
  return { entries, nextPath, list };
}

function readEntry(attrs, entryId) {
  const identifier = parseJson(attrs[LIST.identifier] ?? '', LIST.identifier);
  const poster = parseJson(attrs[LIST.posterPath] ?? '', LIST.posterPath);
  const filmPath = attrs[LIST.filmPath] ?? '';
  const uid = String(identifier.uid ?? '');
  if (!uid) throw new PageChangedError('entry without film id');
  if (!FILM_PATH.test(filmPath)) throw new PageChangedError('entry without film link');

  const fullName = attrs[LIST.name] ?? '';
  const withYear = /^(.*) \((\d{4})\)$/s.exec(fullName);
  const lid = SHORT_ID.test(String(identifier.lid ?? '')) ? String(identifier.lid) : '';
  const index = Number.parseInt(attrs[LIST.index] ?? '', 10);
  const key = String(poster.cacheBustingKey ?? '');
  // A poster the list owner chose for this film instead of the standard one.
  const alternative = String(poster.preferredAlternativePosterId ?? '');
  const posterAlt = /^\d{1,12}$/.test(alternative) ? alternative : '';
  return {
    uid, lid, entryId,
    index: Number.isFinite(index) ? index : null,
    title: withYear ? withYear[1] : fullName,
    year: withYear ? withYear[2] : '',
    filmPath,
    uri: lid ? SHORT_LINK_PREFIX + lid : SITE_ORIGIN + filmPath,
    hasPoster: Boolean(posterAlt) || (poster.hasDefaultPoster === true && !poster.fallback),
    posterAlt,
    posterKey: /^[A-Za-z0-9]+$/.test(key) ? key : '',
  };
}

/** Reads the answer of the poster address; returns the image URL or null if there is none. */
export function parsePosterInfo(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new PageChangedError('poster answer is not JSON'); }
  const url = data && typeof data.url === 'string' ? data.url : '';
  if (!url || url.includes(LIST.placeholderImage)) return null;
  if (!isPosterUrl(url)) throw new PageChangedError('poster image on an unknown address');
  return url;
}

export const isPosterUrl = (url) =>
  typeof url === 'string' && url.startsWith(POSTER_URL_PREFIX) && !url.includes(LIST.placeholderImage);
