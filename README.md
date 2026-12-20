# Rainbowxd

![Rainbowxd: sort Letterboxd lists by poster colour](icons/wordmark.png)

Sort a Letterboxd list by the colour of its posters. A browser extension for Chrome and
Firefox.

**Unofficial. Not affiliated with Letterboxd.**

![Illustration: a grid of placeholder posters, sorted from white through the colours to black](docs/img/preview.png)

*Illustration with placeholder posters.*

## What it does

1. Open one of your lists on letterboxd.com.
2. Click **Sort by colour** at the bottom right.
3. Look at the preview, adjust it with the sliders, drag posters where you want them (select
   several with Ctrl or Shift), or pin a poster to the white, colour or black block.
4. On your own list, click **Reorder in Letterboxd**. The editor opens with the
   new order as unsaved changes. You check the result and click Save yourself.
   For other people's lists you can download the order as a file.

Rainbowxd never changes a list by itself, and nothing leaves your browser.

## Install

**From the stores:** not published yet.

**Unpacked (for now):**

- Chrome: open `chrome://extensions`, switch on "Developer mode", click "Load unpacked"
  and pick this folder.
- Firefox: open `about:debugging#/runtime/this-firefox`, click "Load Temporary Add-on…"
  and pick `manifest.json`.

Details and a test checklist: [docs/testing.md](docs/testing.md).

## Search in a list

On every list page a search field sits in the sidebar below the tags. Type a title or a
year: matching films of the whole list show with their position and page, and the other
posters on the open page fade. A click on a result goes to its page and points the film
out. The other pages of the list are only read once you use the field. It can be switched
off in the overlay ("On the list page").

## Settings

| Setting | Effect |
| --- | --- |
| Start colour | Where the colour sequence begins |
| Colour steps | Groups similar colours and orders each group by lightness |
| Smoothing | Moves posters a few places so that neighbours look alike |
| Reverse | Runs through the colours the other way round |
| Colourful from | How much colour a poster needs to count as colourful |
| White background from | When a poster with a white background joins the white posters |
| Dark posters: colourful from | The same limit for mostly dark posters |
| Position, Order | Where black, white and grey posters go |
| Posters per row | Lets the sorting also match posters above and below each other |

## FAQ

**Does it change my list?** Not by itself. It puts the new order into Letterboxd's list
editor as unsaved changes. Saving is done by you; reloading the editor discards it.

**Can I undo it?** Nothing changes until you click Save in the Letterboxd editor. Reloading
the editor instead of saving discards the new order.

**Do notes and chosen posters of list entries survive?** Yes with "Reorder in
Letterboxd": the entries are moved, not replaced. Do not use Letterboxd's own file
import on such a list: it creates every entry anew, and their notes and posters are lost.

**Why does the first run take a while?** Each poster is loaded once. With four at a
time, 500 films take roughly 20 to 30 seconds. After that the colours are remembered.

**A poster is in the wrong place.** Colour is judged by area, and some posters fool it.
Click the poster and pin it to the block it belongs to, drag it there, or try the
"white background" and "dark posters" sliders. Moves and pins are remembered per list.

**It says Letterboxd has changed its page.** Letterboxd changes its site from time to
time. Please [open an issue](https://github.com/siN161/rainbowxd/issues).

**Does it work on a watchlist?** No. A watchlist has no manual order.

## Privacy

Collects no data. See [PRIVACY.md](PRIVACY.md).

## Development

No build step, no dependencies. Plain JavaScript modules.

```
node --test                 # run the tests
node tools/package.mjs      # build the store packages into dist/
```

- `src/shared/selectors.js` holds everything that depends on Letterboxd's page
  structure. [docs/letterboxd-dom.md](docs/letterboxd-dom.md) describes that structure.
- `src/shared/sort.js` and `features.js` are the colour analysis and the sorting.
- `src/app/` is the overlay, `src/content/` the button on the list page,
  `src/background.js` loads poster pixels.

## Licence

MIT. See [LICENSE](LICENSE).
