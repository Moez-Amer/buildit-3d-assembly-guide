# Task: true-colours

Owner: Moez-Amer · Branch: `task/true-colours` · Worktree: `.claude/worktrees/true-colours`

## Goal
The furniture on screen has the colour of the one in front of the person: they pick theirs in the parts check, from the
colours the manual or the product's web page lists plus a short common list. Never a guess shown as the real colour.

## Files you may touch
- `web/src/finishes.js` (format and rules), `web/src/grain.js`, `web/src/finish.js` (the choice), `web/src/viewer/finish3d.js`
- `web/src/guide.js` (the `finishes` field), `web/src/viewer/Viewer.js` (materials only), `web/src/build.js` (parts check,
  drawer), `web/index.html` and `web/src/styles.css` (one block each), `web/src/scan.js` (one progress line)
- `server/safe-fetch.js`, `server/product-page.js`, `server/finish-lookup.js`, `server/ai.js` (web search option),
  `server/index.js` (last pass of a scan), `server/prompt.js` (COLOURS section), `scripts/finishes.mjs`, `.env.example`
- `tests/finishes.test.mjs`, `tests/finish-lookup.test.mjs`, `tests/ai-search.test.mjs`

## Contracts to respect
- `finishes` is optional and additive; a guide without it renders exactly as before.
- Only colour names, our own colour values and the page's address are stored. No pictures or texts of a maker.

## Acceptance check
```bash
npm test
npm run build
node scripts/check-guide.mjs web/public/examples/bookcase.json
node scripts/finishes.mjs <guide id> --url <product page>   # free, dry run
```
Pick white, black, black-brown, oak and walnut in the parts check, at 1280×860 and 390×844: holes, outlines, labels and
the yellow of new parts stay readable, and the choice is still there after a reload.

## Handoff
Built and tested offline and on public pages fetched by hand. Not yet run: the paid web search
(`node scripts/finishes.mjs d6442464 --search`, about $0.01) and a scan with the COLOURS section in the prompt.
`FINISH_LOOKUP=1` turns the lookup on for scans; it is off by default.
