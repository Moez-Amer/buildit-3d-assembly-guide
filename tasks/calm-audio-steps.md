# Task: calm-audio-steps

Owner: Moez-Amer · Branch: `task/calm-audio-steps` · Worktree: `.claude/worktrees/calm-audio-steps`

## Goal
People in the user test found the step panel tiring to read. It now shows one action, the parts and the tool, and it can
read each step aloud, so a person can build with both hands.

## Files you may touch
- `web/src/build.js` (not `partsCheck`), `web/src/styles.css`, `web/index.html`, `web/src/legal.js` (one sentence)
- `web/src/notes.js`, `web/src/speech.js`, `web/src/readaloud.js` (new)
- `tests/notes.test.mjs`, `tests/speech.test.mjs`, `tests/readaloud.test.mjs` (new), `DESIGN.md`
- (nothing else; `substeps.js` and `viewer/Viewer.js` belong to the finer-steps task, colours to true-colours)

## Contracts to respect
- `viewer.subsOf(step)` returns `[{title, short, need, ...}]`. A title may be null (then the step's own title is used), also
  with one sub-step; up to about 15 sub-steps in a step.
- The guide format, API routes and the database do not change.

## Rules decided here
- The action line leaves things out. `notes.js` shows, word for word, every piece of the manual's text and tip that says
  something more: "do not", "not yet", checks, which way round, sizes, an action of its own. Only plain "put these parts
  in" text and advice without a must stay in the fold. A text that is not English is shown whole.
- Warnings and the "3D view may be wrong" box are never folded.
- Only voices of the device are used. An online voice needs a yes; turning read aloud off takes it back.

## Acceptance check
```bash
npm test
npm run build
node scripts/check-guide.mjs web/public/examples/bookcase.json
```
On the build screen: V turns read aloud on, → speaks the next step, S repeats or stops, opening "Stuck?" stops it.

## Handoff
Done. Open: listen to it on a real iPhone and a real Android phone; German sentences when the first German guide exists.
