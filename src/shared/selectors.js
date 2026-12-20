// Everything that depends on how Letterboxd builds its pages lives in this file:
// URL patterns, element markers and attribute names. See docs/letterboxd-dom.md.
// If Letterboxd changes its pages, this is the only file that should need an update.

export const ISSUES_URL = 'https://github.com/siN161/rainbowxd/issues';
/** Letterboxd profile of the person who makes Rainbowxd; the "Follow" links go there. */
export const AUTHOR_URL = 'https://letterboxd.com/lost_in_a_wave/';

export const SITE_ORIGIN = 'https://letterboxd.com';
export const SHORT_LINK_PREFIX = 'https://boxd.it/';
/** Only images from this address are ever requested by the background script. */
export const POSTER_URL_PREFIX = 'https://a.ltrbxd.com/';

/** Path of a list page in any of its views; groups: user, slug. */
export const LIST_PATH = /^\/([^/]+)\/list\/([^/]+)\//;
export const listBasePath = (user, slug) => `/${user}/list/${slug}/`;
/** A numbered page of the default view of a list. */
export const LIST_PAGE_PATH = /^\/[^/]+\/list\/[^/]+\/(?:page\/\d+\/)?$/;

export const FILM_PATH = /^\/film\/[\w-]+\/$/;
export const SHORT_ID = /^[A-Za-z0-9]+$/;
export const POSTER_WIDTH = 125;
/** Address that answers with the poster image URL of one film as JSON ({url, url2x}). */
/** `alternative` is the number of a poster the list owner picked instead of the film's standard one. */
export const posterInfoPath = (filmPath, cacheKey, alternative = '') =>
  `${filmPath}poster/std/${alternative ? `${alternative}/` : ''}${POSTER_WIDTH}/`
  + (cacheKey ? `?k=${encodeURIComponent(cacheKey)}` : '');
export const POSTER_INFO_PATH = /^\/film\/[\w-]+\/poster\/std\/(?:\d+\/)?\d+\/(?:\?k=[A-Za-z0-9]+)?$/;

/** Markers used when reading the HTML of a list page. */
export const LIST = {
  entryTag: 'li',
  entryClass: 'posteritem',
  entryId: 'data-object-id',
  entryIdPrefix: 'filmListEntry:',
  posterTag: 'div',
  posterMarker: ['data-component-class', 'LazyPoster'],
  name: 'data-item-name',
  filmPath: 'data-item-link',
  identifier: 'data-postered-identifier', // JSON: {lid, uid}
  posterPath: 'data-resolvable-poster-path', // JSON: {posteredBaseLink, hasDefaultPoster, cacheBustingKey}
  index: 'data-list-index',
  nextTag: 'a',
  nextClass: 'next',
  panelTag: 'section',
  panelId: 'userpanel',
  panelName: 'data-list-name',
  panelOwner: 'data-owner',
  panelCanUpdate: 'data-can-update-list',
  panelEditUrl: 'data-edit-list-url',
  placeholderImage: 'empty-poster',
};

/** The page where the owner edits a list. */
export const EDIT_PATH = /^\/[^/]+\/list\/[^/]+\/edit\/$/;
export const editPathOf = (basePath) => `${basePath}edit/`;

/**
 * Letterboxd's list editor. It starts from the changes listed in `updates` (that is how
 * Letterboxd's own importer hands its result over) and shows them as unsaved.
 */
export const EDITOR = {
  root: 'div[data-component-class="ListEditor"]',
  updates: 'data-initial-list-updates', // JSON array of changes; "[]" on a normal visit
  ready: 'form.-initial-hydration-complete', // set once the entries are loaded
  failed: 'form.-error', // the editor could not load the entries
  save: 'form.layout button[type="submit"]:not([form])', // disabled while there is nothing to save
  moveAction: 'UPDATE', // {action, position, newPosition}: what the editor records for a drag
};

/** Where the list page leaves the new order for the editor page (localStorage of letterboxd.com). */
export const HANDOVER_KEY = 'rainbowxd-apply';

/** CSS selectors for the page the user is looking at (content script only). */
export const LIVE = {
  listPage: 'body.list-page',
  panel: 'section#userpanel',
  tags: 'aside ul.tags', // the "Tagged" block in the sidebar; the search field goes below it
  entry: 'li.posteritem',
  poster: '[data-component-class="LazyPoster"]',
  image: 'img',
};
