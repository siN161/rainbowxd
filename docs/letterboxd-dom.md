# Letterboxd page structure (Phase 0)

Observed on 2026-12-19 on real pages. The saved pages are in `fixtures/`. Points marked
**unverified** have not been confirmed in a browser.

## 1. List page

URL: `https://letterboxd.com/<user>/list/<slug>/`, further pages at `.../page/N/`.
Short links (`https://boxd.it/<lid>`) redirect there.

Page-level markers:

| What | Where |
| --- | --- |
| Page type | `<body class="list-page" data-owner="<user>">` |
| List id, name, owner | `section#userpanel[data-component-class="ListSidebar"]`: `data-list-identifier` (JSON with `lid`, `uid: "filmlist:<id>"`), `data-list-name`, `data-owner`, `data-edit-list-url`, `data-can-update-list` |
| Total count | only in `<meta name="description" content="A list of 582 films …">`; do not depend on it |
| Logged-in user | inline script: `person = { username: "", loggedIn: false, … }` (page JS global, not readable from a content script's isolated world) |

Entries:

```html
<ul class="poster-list -p125 -grid">
  <li class="posteritem" data-owner-rating="0" data-object-id="filmListEntry:5067466258">
    <div class="react-component" data-component-class="LazyPoster"
         data-item-name="Casino Royale (2006)"
         data-item-full-display-name="Casino Royale (2006)"
         data-item-slug="casino-royale-2006"
         data-item-link="/film/casino-royale-2006/"
         data-postered-identifier='{"lid":"1alk","uid":"film:27809","type":"film",…}'
         data-resolvable-poster-path='{"postered":{…},"posteredBaseLink":"/film/casino-royale-2006/",
                                       "isAdultThemed":false,"hasDefaultPoster":true,"cacheBustingKey":"23a6a64a"}'
         data-list-index="0" …>
      <div class="poster film-poster">
        <img src="https://s.ltrbxd.com/static/img/empty-poster-125-….png" alt="Casino Royale">
```

| Field | Source |
| --- | --- |
| Film id | `data-postered-identifier` → `uid` (`film:27809`) |
| Short id | `data-postered-identifier` → `lid`; `https://boxd.it/<lid>` is the URI the list export uses |
| Film URL | `data-item-link` (relative) |
| Title | `img[alt]` (title without year) |
| Year | trailing `(YYYY)` of `data-item-name`; there is no separate year attribute. Films without a year have no suffix |
| Position | `data-list-index`, zero-based and continuous across pages (page 2 starts at 100) |
| List entry id | `li[data-object-id]` = `filmListEntry:<id>` |

Pagination: 100 entries per page (582 films → 5 × 100 + 82). `div.pagination` holds
`a.next` (absent on the last page, replaced by `span.next`) and `li.paginate-page`
links; the highest page number is the last `li.paginate-page` link, middle pages are
collapsed into `li.unseen-pages`. Following `a.next` until it is missing is the safest
way to walk the list.

Other views of the same list: `.../detail/` (list view) and `.../by/<order>/` (sorted
views such as `by/name`, `by/reverse`, `by/shuffle`). The button must only read the
default order, so always collect from the base URL, never from a `by/…` URL.
The `detail` view was not readable logged out (Cloudflare challenge): **unverified**.

## 2. Posters

The HTML never contains the poster URL. Every `<img>` starts as the empty-poster
placeholder; the `LazyPoster` component fetches the real URL per poster. From
Letterboxd's own script (function `h` in chunk `DWpwZNy2.js`):

```
GET <posteredBaseLink>poster/std/<width>/?k=<cacheBustingKey>
    e.g. /film/casino-royale-2006/poster/std/125/?k=23a6a64a
→ JSON { "url": "https://a.ltrbxd.com/resized/…jpg?v=…", "url2x": "…" }
```

- Only built when `hasDefaultPoster` is true and there is no `fallback`; otherwise the
  film has no poster (or the `fallback` object is used the same way).
- A list owner can pick an alternative poster per film. The entry then carries
  `preferredAlternativePosterId` in `data-resolvable-poster-path`, and the address becomes
  `<posteredBaseLink>poster/std/<alternativeId>/<width>/?k=…` (verified 2026-12-20 on a
  real list: answers with an `…/resized/alternative-poster/…` image). The extension uses
  it, because that is the poster the list shows. `cacheBustingKey` does not change when
  the owner picks another poster, so the id is part of the cache key.
- Further logged-in variants exist (`optimised` instead of `std`, the viewer's own custom
  poster per film from the page's `person` object, `adult/` suffix). These are not used:
  the viewer's personal choices are not in the page HTML.
- Non-browser clients get a Cloudflare challenge instead. Section 5 has a real answer.
- There is no bulk endpoint. This is one small JSON request per film to letterboxd.com
  (the same request the page makes for each visible poster), plus one image request to
  a.ltrbxd.com.

Guessing the CDN URL from id and slug does not work reliably:
`…/film-poster/2/7/8/0/9/27809-casino-royale-0-125-0-187-crop.jpg` returns 200, the
same pattern for Skyfall returns 403, and the name part differs from the film slug.

Cheaper source, to be tried first: posters already rendered in the open tab have their
real URL in `img.src`. Only entries that are still placeholders, and all entries of
other pages, need the JSON request.

## 3. Edit page

`.../edit/` (from `data-edit-list-url`), saved logged in as `fixtures/edit-page.html`.

The editor is a React application (`div.list-editor-wrapper[data-component-class="ListEditor"]`
with `data-list-lid`, `data-list-version`, `data-list-import-url="/import/list/"`).

- The order lives in the application's memory, not in the form. The `<form>` holds
  only `name`, `tag` and `numberedList` fields; there is no field per entry.
- The entry list is virtualised: of 582 entries only 43 `div.listitem[data-lid]`
  elements exist in the page, inside a container with a fixed pixel height. The rest is
  created while scrolling.
- Each entry has a drag handle and a `button.positionmenu` ("Reorder …").
- Toolbar: `button.js-import-trigger` ("Import titles using our CSV format"),
  `button.sorttrigger` ("Sort by"), and `button[type=submit]` ("Save"), which is
  disabled until something changes.

**How the editor saves (read from Letterboxd's script, chunk `cuAHoxsM.js`, 2026-12-20):**

- The editor keeps a list of changes, not a list of entries. A drag is recorded as
  `{action: "UPDATE", position, newPosition}` (both counted from 0; the entry is taken out
  at `position` and put back at `newPosition`). Other actions: `ADD`, `DELETE`, `CLEAR`,
  `SORT_…`. "Save" sends this list of changes; it is enabled as soon as the list is not empty.
- The editor starts from `data-initial-list-updates` on its root element (a JSON array of
  such changes, `[]` on a normal visit). It loads the entries with these changes applied
  (`POST /s/load-list-entries`) and shows them as unsaved. This is how Letterboxd's own
  importer hands over its result: `/import/list/` answers with the edit page and the
  changes in that attribute.
- The page's script is a module, so it runs after the whole page was read. A content
  script that starts at `document_start` can set the attribute before the editor reads it.

**Importing a CSV replaces the entries.** Seen on a real list on 2026-12-20: after an
import every entry had a new `filmListEntry` number, and 217 of 354 alternative posters
chosen for entries were gone (134 survived; why those is not known). Notes on entries
are attached to the entry in the same way.

**Stage B as built:** the list page leaves the new order as a series of moves
(`src/shared/reorder.js`) in `localStorage` and opens the edit page; `src/content/editor.js`
puts them into `data-initial-list-updates` before the editor starts. The entries stay the
same ones, so notes and chosen posters are kept. The editor shows the result as unsaved
changes; the user clicks Save. The extension sends nothing itself. Afterwards the script
checks that the editor loaded and that Save became enabled, and says so in a note.

Not verified in a browser: this needs the owner's login. Open points are whether the
server accepts several hundred moves in one go, and whether the timing holds in Firefox.

## 4. Own list, someone else's list, watchlist

- Own vs. someone else's list: same markup. `section#userpanel[data-can-update-list]`
  is `"true"` for the logged-in owner (verified) and `"false"` otherwise, including
  logged out on one's own list. This decides whether the overlay offers the editor link.
- Watchlist (`/<user>/watchlist/`): `<body class="… watchlist …">`, entries are
  `ul.grid > li.griditem` instead of `ul.poster-list > li.posteritem`, 28 per page, no
  `data-list-index`, no list id, pagination labelled Newer/Older. A watchlist has no
  manual order, so it is not supported; the content script does not run there.

## 5. Checked in a real browser

- Poster address, real answer:
  `{"url":"https://a.ltrbxd.com/resized/…-0-125-0-187-crop.jpg?v=…","url2x":"…","shouldObfuscate":false}`
- A logged-out run over a list of 758 films (8 list pages, 758 poster lookups, four at
  a time with 120 ms pause) took 25 seconds and was never refused.
- One single lookup was answered with 403 once, at the very start of a session, and
  worked right after. A 403 is therefore retried after a pause before the run stops.
- Poster images load from an extension page when no referrer is sent.
- Film slugs may contain underscores (`/film/cry_wolf/`).
- The list grid showed 5 posters per row in a 1280 px wide window, logged out.

## Fixtures

| File | Content |
| --- | --- |
| `fixtures/list-page-1.html` | list page 1, 100 entries |
| `fixtures/list-page-2.html` | page 2, indices 100–199 |
| `fixtures/list-page-6-last.html` | last page, 82 entries, no `a.next` |
| `fixtures/watchlist-page-1.html` | watchlist, 28 entries |
| `fixtures/edit-page.html` | list editor, logged in, as rendered by the browser |

They are unmodified copies of a real public list and contain its owner's username and
display name. Replace or anonymise them before the repository goes public.

## Sidebar of a list page (search field)

The sidebar is the `aside` that holds `section#userpanel`. A list with tags has a
`section.section` with `h3.section-heading` ("Tagged") and `ul.tags` after it. The search
field is put after that section, or after the panel if the list has no tags
(`LIVE.tags`, `LIVE.panel`). Seen in the saved pages only; not checked in a browser yet.
