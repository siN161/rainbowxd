# Manual testing

The automated tests (`node --test`) cover sorting, colour maths, CSV files and reading
the saved pages. Everything that needs a browser is checked by hand with this list.

## Load the extension unpacked

**Chrome / Edge / Brave** (121 or newer)

1. Open `chrome://extensions`.
2. Switch on "Developer mode" (top right).
3. "Load unpacked" and pick the repository folder (the one with `manifest.json`).

Chrome shows a warning about `background.scripts`. That entry is for Firefox and is
ignored by Chrome; the store package from `node tools/package.mjs` does not contain it.

**Firefox** (128 or newer)

1. Open `about:debugging#/runtime/this-firefox`.
2. "Load Temporary Add-on…" and pick `manifest.json`.
3. Open `about:addons`, select Rainbowxd, tab "Permissions", and make sure access to
   letterboxd.com and a.ltrbxd.com is switched on.

After changing code: press the reload button of the extension, then reload the
Letterboxd tab.

## Checklist

Small list of your own (fewer than 100 films), logged in:

- [ ] A "Sort by colour" button appears at the bottom right of the list page.
- [ ] Clicking it opens the overlay; progress reads "x of n posters" and reaches n.
- [ ] The preview shows every film once; the count in the header matches the list.
- [ ] Each slider and option changes the preview at once.
- [ ] First run: the button on the list page pulses once. The intro shows over the loading screen every time until
  "Don't show again" is clicked; "?" reopens it. With "Show tips" on, selecting a poster shows the pin tip.
- [ ] "Colour order" and "Black, white and grey" start folded. An opened group is still open after closing and
  opening the overlay; a folded group shows "changed" while one of its values is not the default.
- [ ] The colour guide strip beside the grid runs from white through the colours to black, follows the rows when the window is resized, and can be switched off.
- [ ] A poster can be dragged to a new place; the note about manual moves appears.
- [ ] Undo, Redo (also Ctrl+Z / Ctrl+Y) and "Discard all" work; moved posters keep their place when a slider changes.
- [ ] Click selects a poster, Ctrl+click adds one, Shift+click a range, Esc clears; dragging a selected poster moves all of them as one block, and one Undo takes the whole block back.
- [ ] The bar under the grid pins the selection to White, Colour, one of seven colours, or Black (a dot marks the poster); "Automatic" removes the pin.
- [ ] Close the overlay and open it again: moves and pins are still there. Another list starts clean.
- [ ] On a list with an alternative poster chosen for a film, the preview shows that poster. After choosing another one on Letterboxd, the next run shows the new one and a pin on that film is removed (the note says so).
- [ ] With "Group black, white and grey posters by their accent colour" on, such posters with a pink, red or blue detail stand together next to the colourful ones; switching it off puts them back by lightness.
- [ ] "Remove all pins" clears every pin; "Read all posters again" analyses the whole list anew.
- [ ] "Reset settings" first asks "Are you sure?" in the button; only a second click resets, and the question
  goes away after a few seconds or when the button loses focus.
- [ ] Own list, logged in: "Reorder in Letterboxd" opens the editor with the list in the previewed order, Save is enabled, and a note from Rainbowxd says how many entries were moved. Nothing is saved until Save is clicked; "Discard" reloads the normal editor.
- [ ] After saving, the list page shows the new order, and notes and alternative posters of the entries are still there.
- [ ] A foreign list offers only the downloads.
- [ ] On a foreign list "Download sorted list" gives the previewed order (compare the first rows with the screen).
- [ ] An own list offers no file import route: no "Download sorted list", no "Open list editor".
- [ ] Closing and opening the overlay again finishes at once (cache), with the same settings.

List with several pages (more than 100 films):

- [ ] Progress shows "Reading the list, page 2 …" and so on; all films arrive.
- [ ] Starting from page 2 or from a sorted view (`…/by/name/`) still previews the
      whole list in its own order.
- [ ] "Cancel" while posters load closes the overlay; the next run continues where it stopped.
- [ ] The page stays usable while posters load (no freeze).

Search field on the list page:

- [ ] "Search this list" shows in the sidebar below the tags (below the action panel on a list without tags).
- [ ] The first click into the field reads the list page by page; nothing is requested before that.
- [ ] Typing a title or year lists matches with position and page and fades the other posters on the page;
      Escape clears. Letterboxd's own keyboard shortcuts do not fire while typing.
- [ ] A result on another page opens that page and outlines the film; one on the open page scrolls to it.
- [ ] Unticking "Search field below the tags" in the overlay removes the field at once; ticking brings it back.

Someone else's list:

- [ ] Preview and "Download sorted list" work.
- [ ] No "Reorder in Letterboxd" button; the note about importing into an own list is shown.

Edge cases:

- [ ] A film without poster appears at the end, marked "No poster".
- [ ] Logged out on a public list: works, without editor button.
- [ ] Narrow window (below 760 px): the settings move below the preview.
- [ ] German browser language: all texts are German.
- [ ] No button on the watchlist, on film pages or in the list editor.

## Known limits

- Firefox with `privacy.resistFingerprinting` switched on scrambles the pixels an
  extension reads from images. Colours are then wrong. Switch it off for testing.
- If you reach a list by a link inside Letterboxd and the button is missing, reload the page.

## Developer tools

`tools/dump-posters.py`, `tools/compare.mjs` and `tools/sheet.py` sort a local poster
collection with given settings and draw a contact sheet, to compare changes to the
sorting on the same list. Their output goes to `tmp/`, which is not committed: real film
posters must not end up in the repository.


`tools/make-preview.py` draws the README illustration (`docs/img/preview.png`) again: made-up
placeholder cards, sorted by the real sorting code with the default settings.