# Task: finer steps

Owner: Moez-Amer · Branch: `task/finer-steps` · Worktree: `.claude/worktrees/finer-steps`

## Goal
In the user test, too many things happened at once in some steps. On the build screen every sub-step is now one action a
person can do in one go, in one place, in the right order, with a short true title.

## Files you may touch
- `web/src/substeps.js`, `web/src/order.js`
- `web/src/viewer/Viewer.js` (sub-step planning and framing only), `web/src/viewer/trips.js`
- `scripts/audit-3d.mjs`, `scripts/substeps.mjs`, `tests/`
- (not the step panel, not `guide.js`, not the materials: other tasks own them)

## Contracts to respect
- `viewer.subsOf(step)` gives `[{title, short, need, parts, turns, unseen}]`. `need` is always a list. `title` is null only
  when nothing is put in, moved or turned in the step. `unseen`: the pieces are on the step's parts list, but the guide
  does not say where they go, so the 3D view cannot show them.
- "Split" is `subsOf(step).length > 1`, not a title that is there.
- Landing page, render page and xcheck show whole steps (viewer option `split` off).
- The rules use the guide's data only. A title never says more than the guide knows.

## Acceptance check
```bash
npm test
npm run build
node scripts/check-guide.mjs web/public/examples/bookcase.json
npm run substeps                       # 0 title defects, every count adds up
npm run audit3d -- --compare before    # no new board passes through another
```
UI changes: screenshots at desktop 1280×860 and phone 390×844.

## Handoff
Done: the rules, the order of the boards, the ways in, the framing, tests. Open: see "Known limits" in the pull request;
the step panel has to show the manual's own text where `unseen` is set or the title is null.
