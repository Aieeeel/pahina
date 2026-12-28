# Pahina

A private reader for your own books. The pages look and turn like paper.

- **Open it:** double-click `Open Pahina.command` (or run `sh serve.sh` and go to http://localhost:8732). It works without internet and without Claude.
- **Online:** https://aieeeel.github.io/pahina/ (the `gh-pages` branch, a copy of `app/`). Only the app is public, never a book.
- **Reads:** EPUB, PDF, Word (.docx), text, Markdown, saved web pages and .cbz comics. Not Kindle files, and not books locked by a store.
- **Turn pages:** left and right arrow keys, the arrows at the sides, a click on the left or right page, a swipe, or pull a corner.
- **One page or two:** the button with a single page, or `p`. Remembered for every book. Hidden on phones and for wide PDF pages, where two never fit. **Aa** also has Automatic.
- **Dark pages:** the moon, or `d`. Goes to Night or Black, whichever was used last, and the sun goes back. PDF pages turn dark too; comics and picture books keep their colours, only softer.
- **Zoom:** the magnifying glass with a plus, two fingers (screen or trackpad), Ctrl and scroll, a double tap, or `z`. Up to 500%. Move by scrolling or dragging, `Esc` ends it.
- **Full screen:** the button with four corners, or `f`. The pages take the whole width, and text gets wider margins on very wide screens so lines stay readable. PDF pages and comics keep their shape. The bars come back when the mouse touches the top or bottom. `Esc` leaves it. Hidden where the browser cannot do it (iPhone).
- **Where the books are:** only in the browser that added them, on that device. Settings can save one copy file with everything, and bring it back anywhere.
- **Tests:** `node --test tests/core.test.js`, `node tests/offline.mjs`, `node tests/zoom.mjs`, `node tests/full.mjs` and `node tests/one.mjs`.

## For whoever changes the code
Plain HTML, CSS and JavaScript in `app/`, no build step. `pages.js` lays out and turns the pages, `reader.js` is the reading screen, `files.js` opens the file types, `core.js` has the parts without a screen, `store.js` keeps books on the device.
New files must be added to the list in `app/sw.js`; raise its version (`pahina-1`) when files are removed.
Included work of others: PDF.js (Apache 2.0, `app/vendor/pdf/`) and the fonts Literata, EB Garamond, Atkinson Hyperlegible Next and Schibsted Grotesk (SIL Open Font License, texts in `app/fonts/LICENSES.txt`).
Put a new version online: commit, then `git push origin main` and `git push origin $(git commit-tree HEAD:app -p origin/gh-pages -m "What changed"):refs/heads/gh-pages`.
