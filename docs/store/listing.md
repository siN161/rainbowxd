# Store listing texts

## Name

Rainbowxd (unofficial colour sort for Letterboxd)

## Short description (132 characters max. in the Chrome Web Store)

Sort your Letterboxd lists by poster colour. Unofficial, not affiliated with Letterboxd. Nothing leaves your browser.

## Description

Rainbowxd turns a Letterboxd list into a colour gradient.

Open one of your lists, click "Sort by colour" and you get a preview of the whole list
ordered by the colour of its posters: white posters first, then through the colours,
dark posters last.

- Preview before anything changes
- Settings with instant effect: start colour, colour steps, smoothing, how white or
  dark posters are treated, grid width
- Drag posters where you want them, several at once, or pin a poster to a colour
- Hands the new order to Letterboxd's list editor as unsaved changes; notes and chosen posters of the entries are kept
- Download the order of someone else's list as a file
- Works on other people's lists too (preview and download)
- Search field on list pages: find a film of the list by title or year, across all its pages

Rainbowxd never changes your list by itself. You check the result in the Letterboxd list
editor and click Save yourself.

Private by design: no account, no server, no tracking. Everything is computed in your browser.

This is an unofficial fan project. It is not affiliated with, endorsed by or connected
to Letterboxd. Open source (MIT): https://github.com/siN161/rainbowxd

## Category

Chrome: Fun (or Productivity). Firefox: Photos, Music & Videos.

## Permission justifications

| Permission | Why |
| --- | --- |
| `storage` | Remembers the sorting settings, per poster a few colour values so a second run is instant, and per list the posters moved or pinned by hand. Stays in the browser. |
| Host `https://letterboxd.com/*` | Adds the button and the search field to list pages, reads the pages of the list the user is viewing plus the poster address of each film on it, and puts the new order into the list editor of the user's own list as unsaved changes. |
| Host `https://a.ltrbxd.com/*` | Loads the poster images so their colours can be measured. Browsers do not let a page read the pixels of images from another address without this permission. |

Single purpose (Chrome): tools for Letterboxd list pages. It sorts a list by poster colour and
finds films within a list.

Remote code: none. All code is in the package; nothing is downloaded and executed.

## Data use (Chrome) / data collection (Firefox)

No data is collected, transmitted or sold. The manifest declares
`data_collection_permissions: { required: ["none"] }` for Firefox.
Privacy policy: https://github.com/siN161/rainbowxd/blob/main/PRIVACY.md

## Before submitting

- Screenshots must show placeholder posters, not real film posters.
- No Letterboxd logo or brand colours in icon, screenshots or promo images.
- `icons/wordmark.png` (1200 x 360) is the wordmark; use it as the base for promo images.
- Chrome package: `dist/rainbowxd-<version>-chrome.zip`; Firefox: `…-firefox.zip`.
- AMO asks for source code only if code is minified or generated. It is neither.
