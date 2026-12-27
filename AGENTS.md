# Buildit: rules and project context for every AI tool

Claude Code, Codex, Gemini, Cursor and teammates all read this file; Claude reads it through `CLAUDE.md` (`@AGENTS.md`).
Put rules and project facts here, not in one tool's own file, so every tool works from the same page.

## Rules for every AI tool
- Never credit an AI tool or agent for work in this repo: no `Co-Authored-By` or "Generated with …" lines, no tool or
  agent names in commit messages, pull request text or code comments, and no bot as author. The person who runs the tool
  is the author.
- Commit messages are clear and professional. A summary line in the imperative mood, at most 72 characters, no full stop
  ("Add pause control to the build screen"). Then a blank line and a short body that says what changed and why, wrapped
  at 72 characters and grouped by area when the change is large. No emojis, no filler, one logical change per commit.
- Log every fix, issue or improvement as one row in `IMPROVEMENTS.md` (date, area, problem, change, status). It is local and
  gitignored: never commit it.
- Ask a human before anything that publishes or cannot be undone: push, merge, deploy, sending email, deleting data or
  migrations, money. Committing your own finished work on your own branch is fine.
- Never commit `.env`, `server/data/`, `CLAUDE.md`, `IMPROVEMENTS.md`, `HANDOFF.md`, `.claude/`, `.agents/`, `.codex/`, `.impeccable/`.
- Private business context lives only in the local `CLAUDE.md` ("Business context"). Read it if you need it; never copy it
  into a committed file.
- Accuracy beats polish: a wrong instruction is worse than a missing one. Re-run any bug a reviewer claims before fixing it.

## Switching between Claude and Codex
Both tools read this file and see the same folder and git branch, so you can switch at any point. The conversation does not
carry over, so it goes in `HANDOFF.md` (project root, local, gitignored).
- **"hand off" / "handoff"** (the user's message alone is enough; also do it before stopping in the middle of a task):
  overwrite `HANDOFF.md` with 1. the task and its goal, 2. branch and folder, 3. what is done (commits), 4. the next step,
  5. how to check it (commands, screenshots, expected numbers), 6. decisions taken and open questions, 7. uncommitted changes
  (`git status --short`). Reply with one line saying it is written and what the next step is.
- **"pick up"** (alone is enough): read `HANDOFF.md`, then `git status` and `git log --oneline -5`; say in two lines what you
  are picking up and the next step, then carry on. No `HANDOFF.md`: say so and ask what to work on. When the task is
  finished, delete `HANDOFF.md`.
- At the start of any session, if `HANDOFF.md` exists, mention it in one line (task and date) even if not asked.
- **Giving a task to the other tool from inside a session** (it runs in the same folder and reports back):
  - Claude → Codex: `codex exec -C <folder> "<brief>" </dev/null` (without `</dev/null` it can wait forever for more input
    when started from another tool). Codex's sandbox may not be allowed to write git metadata inside a
    worktree; let it leave its changes uncommitted, then review and commit them yourself.
  - Codex → Claude: `claude -p "<brief>"` in the folder, or `claude --bg -w <name> "<brief>"` for its own worktree in the background.
  - A brief names the goal, the files it may touch, how to check the result, and asks for `HANDOFF.md` at the end.
- Design work uses the impeccable skill in both tools: Claude finds it in `.claude/skills/`, Codex in `.agents/skills/`
  (links to the same folders), and its design hook runs in both (`.claude/settings.local.json`, `.codex/hooks.json`).

## Team workflow
- Lead: Moez-Amer. The lead merges pull requests and is the only one who pushes to `main` directly.
- Everyone else never pushes to `main`. The way in:
  1. `git switch -c task/<name>` from an up-to-date `main` (`git pull` first),
  2. commit on that branch, then `git push -u origin task/<name>`,
  3. open a pull request into `main` on GitHub (the template lists the checks); the lead reviews and merges it.
  GitHub enforces this (ruleset "main: pull requests only, the lead merges"): `main` only changes through a pull request,
  only the lead can merge or push to it, and it cannot be force-pushed or deleted.
- One task per person or agent, on its own branch `task/<name>`, ideally in its own worktree (see "Several agents at once").
- Each task gets a file `tasks/<name>.md` made from `tasks/_template.md`: owner, branch, goal, the files it may touch, and an
  acceptance check. Claim it with one line in `docs/STATUS.md` before starting. Never two people or agents on the same files.
- Changes to shared contracts (the guide format in `web/src/guide.js`, API routes, the database) are agreed with the lead first.
- Before opening a pull request: `git fetch origin && git merge origin/main`, fix conflicts, run `npm run build` and
  `node scripts/check-guide.mjs web/public/examples/bookcase.json`. UI changes: add desktop (1280×860) and phone (390×844) screenshots.

## Several agents at once
One agent per task, each in its own git worktree and branch.
- Claude: start each from the project root with `claude -w <task-name>` (worktree in `.claude/worktrees/<task-name>`).
  `.worktreeinclude` copies `.env`, `server/data/`, the local skills and the Codex setup into it. Run `npm install` there first.
- Codex: open that worktree folder as the project, or use Codex's own worktree option and copy `.env` into it.
- 5173/8787 belong to the main copy. In a worktree, run the app on its own pair, e.g. `WEB_PORT=5174 PORT=8788 npm run dev`
  (vite.config.js, the server's sign-in links and the xcheck/eval scripts all read WEB_PORT and PORT).
- Keep each task to its own files where possible (pipeline: server/; capture: web/src/scan.js; editor/viewer: web/src/build.js,
  viewer/).

## What this is
Buildit is an app that turns a flat-pack furniture manual (IKEA-style) into an interactive 3D assembly guide.
The user scans the paper manual with their phone camera. Claude (via the API) reads the pages and returns a
structured guide. The app then shows:
- a 3D view where each step animates: boards fly into place, dowels and cam screws go in, cam locks turn
- realistic parts (hole patterns, real hardware shapes) so people can match the screen to the real parts in front of them
- simple written instructions, a "take these parts now" list, tips and safety warnings
- a parts bench with a picture, label, count and a "how to recognise it" line for every part
- an actual-size view of hardware (calibrated with a bank card) so a real screw can be laid on the phone to check it
- a "Stuck on this step?" box that asks Claude about the current step

Core product insight: the 3D view must let a person cross-match virtual parts with the real objects
(which board, which way it faces, which hole, which screw). Accuracy matters more than polish.
A wrong instruction is worse than a missing one.

## Status (26 Oct 2026)
- Working: example bookcase guide (`web/public/examples/bookcase.json`) renders and animates correctly
  on desktop and phone widths. Server, routing, saved guides and the camera/upload UI are built.
- NOT yet tested: real AI scanning end to end (needs an API key and a real manual).
- The owner's main complaint so far: earlier demos did not match their real manual. That was because
  no manual had actually been read: the bookcase is invented. The next job is to scan their real
  manual and make the output match the paper.

## Run
```bash
npm install
cp .env.example .env     # add ANTHROPIC_API_KEY
npm run dev              # API on :8787 + Vite (https) on :5173
```
Phone on the same Wi-Fi: open the Network URL Vite prints (https, self-signed cert, accept the warning).
HTTPS is required for getUserMedia (live camera) on phones.

## Layout
- `web/index.html`: both screens (home/scan, build) and the actual-size dialog
- `web/src/main.js`: routing (`#/guide/<id>`), guide list, screen wake lock
- `web/src/scan.js`: live camera with a shutter, photo/video/PDF upload (video → de-duplicated frames; PDF is sent whole,
  up to 24 MB, and the server passes it to Claude as a `document` block; if Claude rejects the PDF the server replies
  `code:"pdf_rejected"` and the browser renders the pages to JPEGs with pdfjs-dist and resends), POST /api/analyze (NDJSON stream)
- `web/src/build.js`: build screen UI: step card, parts bench, info popover, ask box
- `web/src/guide.js`: **the guide format + `normalizeGuide()` validation, shared by server and client**
- `web/src/check.js`: automatic guide check, shared: board overlaps/gaps/floating, board and hardware counts vs. parts list,
  hardware off its board or on the wrong face, dowels/cam screws that point into no board, cam screw ↔ cam lock pairing,
  nails that miss the board behind, "take these parts" lists that miss hardware used in the step, and a piece that could not
  stand while it is built (`tips-over`, 27 Nov 2026: whatever stands in its final place after a step must have its weight over
  the boards it stands on; groups and everything after `scene.wall_step` are left out; one line per stretch of steps).
  Fittings put in from underneath while the piece stands (`from-below`, 19 Dec 2026: pointing down, within 200 mm of the
  floor, in the pose of the board's group at that step): manuals turn the piece over, so the repair adds or changes a group.
  A bracket fitted in the wall step that does not reach the wall behind the piece (`wall-turned`, 20 Dec 2026: ANDREA's
  anti-tip bracket hung inside the cabinet, its wall arm towards the front); autofix turns it until it reaches.
  Shaped and tilted parts are tested on their real surfaces by `web/src/collide.js` (surface samples + signed distance per
  primitive; side test for thin grilles/domes). Overlaps that are meant (pole in socket, shaft in hub) are declared with
  panel `into: [keys]`; open grille centres with `hole`.
  Server runs it after each scan and, if it finds errors/warnings, does a repair pass (env `CHECK_REPAIR=0` turns it off;
  `CHECK_AUTOFIX=0` also skips the code corrections, so the guide is the model's reply as it came; the fix is kept only if it has fewer problems and the same step count). Then a compare pass, OFF by default since 15 Nov 2026 (env `RENDER_COMPARE=1` turns it on; it never corrected a real
  instruction error in 14 scans and its renders frame the loose floor parts too, so the assembly is too small to check):
  `server/render.js` renders the guide with headless Chrome (playwright-core, `web/render.html`) at the parts check and up to 7 steps,
  and Claude compares the pictures with the manual (reply `NO_CHANGES` or a corrected guide, kept if the check is not worse).
  Joints (4 Nov 2026, guide.js, used up in normalizeGuide so stored guides hold exact numbers): panel `attach:{to, face, x/y/z:
  start|center|end|mm, gap}` places a board flush on another board's face; hardware `at`+`to`+`n` = an evenly spaced row;
  a cam lock without `at` is put where a cam screw pointing into its board ends (`camLockSpot`). autofix also moves
  unpaired cam locks there, board by board. The repair gets at most 60 problem lines (errors first).
  Before each AI repair, `web/src/autofix.js` makes safe corrections in code (slide a part out of a small overlap, turn a screw on a
  shaped part that points at the part it should join); each is kept only if the check gets better. Repair and compare replies are
  edit lists (`web/src/edits.js`: `{"edits":[{"panel":"B1","set":{...}}, ...]}`), not whole guides (4 Nov 2026: Kimi took 12–14 min per
  full rewrite). Screws that hold a fitting (bracket, foot, knob, any hardware with its own shape such as a screw-on shelf
  support, or a runner or clip drawn as a fitting panel) only have to go into the board under it, and may go through the
  fitting's own hole; feet drawn as hardware count for the floor test (by their drawn height); a door with hinges or a thin
  back in its groove is not "floating"; `merged-boards` only looks at boards made mostly of flat wooden boxes; furniture
  from another box is left out of the floating, from-below and take-list checks (20 Dec 2026: on Astra scans of 10 manuals
  every repair that changed something answered a false alarm, and on LINE 2L it turned feet and clips into boards, which
  broke the build screen). A repair that turns a part between board and hardware, or changes `fitting`, is thrown away.
  The build screen shows a dashed
  "3D view may be wrong in this step" box per step. CLI: `node scripts/check-guide.mjs <guide.json>`.
- `web/src/viewer/Viewer.js`: Three.js scene; builds everything from the guide: floor layout for step 0,
  keyframes, staggered timing, auto camera (wide + close-up), labels, tap-to-identify, thumbnails
  (19 Dec 2026) A part whose straight way into its final place would pass through boards already there slides in
  through a free side instead (`planSlides`: front first, then top, back, sides), e.g. drawers from the front. The camera
  may turn under the piece (max 166°) to see fittings put in from below.
  (21 Dec 2026) A hinge drawn as a traced shape (name or kind says hinge) is one rigid shape in the finished, shut
  position, so its door leaf stood up at 90° on the loose side panel and stayed behind when the door stood open.
  `planLeaves` finds the leaf (the meshes another board's screws go through, plus what hangs on them beyond the pin) and
  the pin (a cylinder next to the leaf, along its face): until those screws go in, the leaf lies open flat as the
  manual draws a loose hinge (also in the parts picture); from then on it moves with that board (`poseLeaf`), so an open
  door takes it along. Meshes of a traced shape carry `userData.prim` (their primitive's index) for this.
  (21 Dec 2026) A dowel or cam screw also makes its hole in the board it joins (`pegHole` in guide.js: in the face it
  enters by, on its line; plain boards at right angles only), drawn from the parts check on, as a real board comes
  drilled. A board that goes onto pegs comes in along them for the last part of its way, so they go into its holes
  (`planPegs`): of two boards the later one moves; in one step the one that then comes from above, else the smaller
  one, and it comes after the other. Not when the straight part would pass through a board or under the floor.
  (21 Dec 2026) `planSlides` looks at every move into a place (the finished piece, or a working position from the floor),
  not only a board's last keyframe: the CORINTH drawer put in at step 8 went through the cabinet because the castor turn
  at step 10 came after it. Not for a built piece turned from one pose to another. Walls are the boards that stand still
  in that step, where they then are (other-box furniture too). Sides are turned with the pose, never from below or under
  the floor; the spot outside is past the boards the piece lies between (a rod low in a cabinet comes out past its front
  edge), and a much shorter side wins over the order (a back panel from behind). The trip to that spot is checked as well
  (`clearTrip`, swept between 80 points): if it passes through a board it curves in from further out and round one side
  (`kf.via`, control point of a curve) or goes over (`kf.lift`), the shortest detour that clears; else it stays as it was.
  (26 Dec 2026) A group that cannot lie under its final place goes to the free spot nearest the build and uses floor
  an earlier group has left (HEMNES' drawers lay in a row 28 m long). The wide view frames what the step works on with what
  it is joined to by then, not every assembly on the floor, and the camera's limit grows with the view asked for. A
  ready-made `foot` is screwed out until it stands on the floor, as far as its thread allows; its `d_mm` is the pad's width.
  (27 Dec 2026) A close-up of fittings looks from a side where they can be seen (`clearView`): the usual side while it shows
  them, else the side that shows the most with the least turning, big fittings counting for more. When no side shows half of
  them (inside a closed cabinet, in a joint), the boards in the way are drawn see-through while the close-up is on (`setFade`).
- `web/src/viewer/parts3d.js`: 3D models: panel with holes, dowel, cam_screw, cam_lock, nail, shelf_pin, screw, bolt, bracket
- Manual next to each step (7 Nov 2026): scans keep their manual in `server/data/pages/<id>/` (the PDF, or page JPEGs when
  the browser made them from a PDF; photos are not stored, their order is not page order). Guide field `manual`.
  The step card shows "Compare with the manual · page N" (`web/src/manual.js` renders the PDF page with pdf.js).
- Working positions: guide `groups:[{key, panels, until, rot, pos?, from?}]` = boards built together in another pose (lying flat, on
  the back) from each board's step (or from `from`, 20 Dec 2026: a piece built standing and turned over later, such as a
  cabinet laid upside down for its castors) until `until`; the viewer turns the group as one and sets it on the floor. Turning over or
  standing up (group to group, group to final place) moves the group as one body about its centre, lifted clear of the floor;
  the boards share one start time (per-step `delays` in Viewer.js). The example bookcase is built this way since 27 Nov 2026
  (on its side, then on its front for the back board, stood up in step 8 of 10).
  Two rules in code (21 Dec 2026), because the AI's groups were the main source of wrong poses (Astra writes 3-35 groups per
  guide, Opus 0-1): a group that turns the whole piece starts at the step whose text puts the piece in that pose when its
  first step's text does not (`timeTurns` in guide.js: the CORINTH cabinet stood upside down from step 2 instead of step 10);
  and a group lies under its final place only when it is clear of everything else on the floor at every step it lies there,
  other groups included, else beside the build (Viewer.js).
  A group that ends while only fittings go in ends at the next step when that one shows nothing and its text puts the part
  down (`lateTurns` in guide.js, 25 Dec 2026: HEMNES' top lay on the frame before the dowels under it went in).
  Check `merged-boards` warns when a part's shape is several thin boards (a drawer drawn as one box).
- `npm run xcheck -- <id> [from] [to]` (dev server running): manual page next to the app's 3D view for every step,
  into server/data/xcheck/<id>/. Use it after every scan: the automatic check cannot see disagreement with the paper.
- `npm run audit3d [-- ids] [--save name | --compare name]` (dev server running, 21 Dec 2026): runs the viewer on every
  stored guide and reports what the check cannot see, because the viewer makes it (boards passing through each other on
  the floor or in working positions, and steps whose view does not show the pieces they work on, `hidden` = something in front
  covers all fittings of a close-up, measured on the picture); `--save`/`--compare` list every piece a change moved. Run it before and after
  every change to Viewer.js or guide.js, so a fix is a rule for all guides, measured on all of them, not a patch for one.
- Hardware models (7 Nov 2026): `assets/blender/hardware.py` builds them in Blender (`npm run models`, needs Blender 5.2) and
  exports `web/public/models/hardware.glb` (~400 KB: dowel, cam_screw, cam_lock, screw, allen_bolt, knob, foot, cap, hinge,
  hinge_plate; each form under 2,000 triangles). Viewer axes, mm, built along +x; children "head"/"shaft" scale with d_mm/len_mm;
  a child with a `style` property ("mount=clip-on") is kept only when the part's style says so; materials are
  names swapped for the viewer's own. parts3d.js loads it (`hardwareReady`) and falls back to the built-in models.
  Helpers in `assets/blender/lib.py`; picked fitting models in `assets/blender/fittings/<kind>.py` (loaded by hardware.py).
- Fitting models (20 Dec 2026, `docs/fitting-models.md`): one model per kind of special fitting, with settings, listed in
  `web/src/fittings-data.js` (read through `web/src/fittings.js`; guide.js HW_KINDS, the viewer, the check, sub-step
  words and the prompt all follow it). Forms = visible differences (`style`, one piece per value, first = default);
  sizes = `len_mm` grows pieces with role `mid` along the model's `along` axis and moves `end_a`/`end_b`, `d_mm`
  scales `head`; fine detail is ignored. The scan uses a model only when outline, hole pattern and size match, else it
  traces a shape. A model that does not turn itself lies like a traced shape (`familyAxes`: +x out of the surface).
  New models: `node scripts/fittings.mjs missing` (the to-do list) → `build <guide> <part>` (the scan model writes Blender
  code; each try is checked, run in a sandbox with no network or home folder and rendered into an HTML report) → a person
  picks one with `approve <kind> <try>` (rebuilds hardware.glb in the sandbox, runs the tests) → `use <guide> <part>
  <kind> --copy|--apply`. `try <kind> <code.py>` checks hand-written code without AI. Output in `server/data/fittings/`.
  The viewer builds one model per part and copies it (shared geometry), and shares materials per part+step:
  the 74-step test manual went from 1,829 to 935 draw calls and 1,788 to 257 geometries.
- `web/src/actualSize.js`: true-size SVG profiles per hardware kind
- `server/index.js`: Express: `/api/analyze` (images → Claude → normalized guide saved to `server/data/guides/<id>.json`),
  `/api/ask`, `/api/guides`, `/api/guides/:id`, serves `dist/` in production
- `server/prompt.js`: **the instructions Claude gets with the manual photos (main lever for accuracy)**
- `scripts/make-example.mjs`: generates the example bookcase JSON
- `assets/brand/` (4 Dec 2026): the logo for use outside the app (SVG with the lettering as shapes, PNGs, YouTube picture,
  banner and watermark, link preview), with usage rules in its README. `node assets/brand/make.mjs` makes them again from
  the website's own logo (needs Python fontTools).

## Accounts and website (8 Nov 2026)
- Landing page (`#/`, live 3D hero from the example, `web/src/landing.js`), sign-in (`#/signin`, `#/signin/<token>`), My guides (`#/app`),
  privacy/imprint DRAFTS with [placeholders] (`web/src/legal.js`), routing in `web/src/main.js`. Fonts self-hosted (@fontsource; no Google, German GDPR).
- Sign-in by email link: `server/auth.js` + `server/db.js` (node:sqlite, `server/data/buildit.db`). Tokens and sessions stored as SHA-256 only;
  link token after `#`, used by POST behind a Continue button that first shows the masked email (`/api/auth/peek`); cookie `__Host-bi_session`.
  CSRF: every /api change needs header `x-buildit: 1` (web/src/api.js adds it) + Sec-Fetch-Site check + SameSite=Lax.
- Access: guides table (owner, public). A guide: its owner, everyone if public, and the team (ADMIN_EMAILS). Others get 404.
  The original manual (PDF, page pictures, the guide's `manual` field) follows its guide since 27 Dec 2026: everyone for a
  library guide, signed in or not ("Compare with the manual"); only the owner and the team for someone's own scan.
  The team looks at other people's scans to find and fix mistakes (27 Nov 2026), done openly: read only (no delete, no
  rating), said on the scan card and in the privacy policy (Art. 6(1)(f), people can object by email), and every look at
  someone else's private guide, manual or help box is recorded in `admin_views` (admin, guide, guide/manual, day;
  `node scripts/admin-views.mjs [guide id]`). Admins' "My guides" lists those scans under "Other people's scans", without
  names or emails. Tested with test accounts: other people and signed-out visitors get 404 for someone's guide,
  manual, rating and delete; admins can open but not delete or rate, and each look is recorded.
- Ratings (27 Nov 2026): "How helpful was this guide?" on the Done screen. Signed in only, one per person and guide (saving
  again changes it), for any guide the person can open plus the example. Kept in Supabase since 12 Dec 2026 (table
  `guide_ratings`, view `guide_rating_summary`, `server/rating-store.js`; account deleted → its ratings go; guide deleted →
  its ratings go). Count and average are public: on the library cards, in the build screen's top bar and on the Done screen,
  for everyone who can open the guide, signed in or not. API: `GET /api/guides/:id/rating` (anyone who can open the guide:
  `{summary:{ratings, average}, rating}`, own rating only when signed in), `PUT /api/guides/:id/rating` (signed in;
  {stars 1–5, comment ≤ 500 chars, plain text}, 30 saves per account per hour),
  `GET /api/ratings` (admins: per-guide summary + newest comments, without who wrote them). CLI: `node scripts/ratings.mjs [--comments]`.
- Scan size limit (`server/limits.js`): before any AI call the server counts a PDF's real pages (pdf.js) and the request's
  tokens (Anthropic token count, free). A page over 4,000 tokens counts as more than one, and over 60 pages' worth is
  refused. No prices and no AI spending limit per scan (removed 19 Dec 2026): Buildit is a course project for now, and
  whether people would pay is asked in the user test, not set on the website. The 27 Nov – 18 Dec example prices and
  per-scan budget skipped the repair pass on normal manuals. Each scan's cost is still saved in the guide's `cost`;
  older guides may still hold a `billing` field (admins only).
- Supabase (required since 12 Dec 2026, SUPABASE_URL + SUPABASE_SECRET_KEY; the server does not start without it) is where
  finished guides (`processed_guides`: JSON, owner, public flag, library title/article) and ratings (`guide_ratings`) are
  kept; every write is awaited and an outage answers 503 (no local fallback). SQLite keeps accounts, sessions, help-box
  counts and the team's look records. Details, cutover and recovery: `docs/guide-storage.md`. One-time imports of older
  local data: `node scripts/migrate-guides.mjs` and `node scripts/migrate-ratings.mjs` (dry run first, then `--apply`).
  Original manuals (PDF, page pictures) still stay on disk in `server/data/pages/`. Migrations in `supabase/migrations/`.
  Tests: `npm test` (offline, a stand-in for Supabase); `node scripts/test-supabase.mjs` against the real project.
  Scanning: ADMIN_EMAILS only (`SCAN_ACCESS=everyone` opens it); others read that only the project team can scan. No word about money, early access or a launch on the site (27 Dec 2026).
  `scripts/notify-scan-open.mjs` sends the one promised "scanning is open" email.
- Email (24 Nov 2026): `server/mail.js` sends everything: Resend when `RESEND_API_KEY` is set, else SMTP (`SMTP_URL`). Keys only
  in `.env`. Resend's test sender `onboarding@resend.dev` (the development default) only reaches the Resend account's own
  address; real users need a verified domain and `MAIL_FROM` on it. In development a failed email still prints the link in the log.
- Hosting (27 Dec 2026): Hetzner Cloud from the start, no Raspberry Pi. `deploy/setup.sh`, `deploy/push.sh`, steps in `docs/hosting.md`.
- Env: `npm run dev` sets DEV=1 (sign-in links printed in server/data/server.log when no email is sent). Without DEV the server
  refuses to start unless APP_URL (https), MAIL_FROM (not the Resend test sender) and RESEND_API_KEY or SMTP_URL are set;
  TRUST_PROXY = number of proxies. `npm start` builds first.
- Scripts eval/xcheck sign in as the first ADMIN_EMAILS via `scripts/session.mjs`.
- Built in a build → independent reviewer agent → fix loop (3 rounds).
- Website look (17 Nov 2026, replaces bold yellow): "Box & label". The page is the flat-pack box: kraft cardboard ground (#E2C9A7, brightened from #CDAD82 on 27 Nov 2026,
  faint dot screen), content on white box-sticker labels with a millimetre ruler on the top edge and dashed perforations, black print
  (#171512) for text and primary buttons, Archivo 650 sentence case headings, Atkinson body, JetBrains Mono only for part numbers,
  counts and sizes. Yellow = logo and "new in this step" only; red = "may be wrong" and errors only. One world for website and build
  screen (`web/src/styles.css` tokens + build screen, `web/src/site.css` website pages). Picked from rendered mock-ups after the owner
  rejected three calm palettes as "like other vibe-coded UI": always show rendered mock-ups, not descriptions. Direction contract in
  `.impeccable/surfaces/web-index-html.md`; rules in `DESIGN.md`. References the owner likes: usebygga.com (build-screen usability).
- Manuals (24 Nov 2026; called "Available manuals" until 27 Dec 2026, when all stored guides went in): `#/manuals` (`web/src/manuals.js`), linked in the header on every page, no sign-in needed.
  The library = guides with `public = 1` in the guides table, listed under its `title` and `article` columns. Manage it with
  `node scripts/library.mjs` (list | `add <id> --title "…" --article "…"` | `remove <id>` | `covers [id …]`, the last with
  `npm run dev` running). `/api/library` returns one card per guide (read from the guide file, cached until it changes) plus
  the example. Covers are JPEGs of the finished piece: `server/data/covers/<id>.jpg` (`/api/library/:id/cover.jpg`), the
  example's in `web/public/examples/bookcase-cover.jpg`. The original manual (PDF, page pictures) of a library guide is
  open to everyone too (`manualViewable` in server/index.js); it is never put in the repo.
- Build screen (17 Nov 2026): full height, no page scroll; top bar (logo, product, tabs Parts · Build n/N · Done, All parts drawer, ? help);
  3D stage left, step panel right with a fixed "Done, next step" bar (3D on top on phones). Step 0 = tick-off parts check (ticks in
  localStorage `bi-ticks-<id>`). `#progress [data-i]` strip is used by `scripts/xcheck.mjs`. Camera (Viewer.js): own wheel zoom toward
  the pointer with an eased glide (`zoomBy`, mouse/trackpad/pinch tuned), right/middle/Shift-drag pans, double-click centres (`centreOn`),
  limits from model size, `setInsets()` keeps the model clear of the stage controls, `setFinished()` for the Done view. Keys: ← → + − 0 R L.
  Part tags: one per board, placed per step on a spot the camera sees and clear of other boards (`anchorFor`); overlapping tags lift.
  Landing preview: `hideLoose` (boards still on the floor hidden unless the step works on them), `wideOnly` (whole piece every step).
  Sub-steps (25 Dec 2026, `web/src/substeps.js`, after the user test: too much happened in one step): every sub-step is one
  action in one place. Turning the piece, then fittings board by board and kind by kind, boards one at a time in the order
  `web/src/order.js` works out, joining screws, cam locks, caps. Limits in `LEVELS`, coarser above 10 sub-steps. Titles (60
  characters at most) come from the guide, never from the AI; null when nothing goes in, moves or turns; `unseen` = on the
  parts list but not placed in 3D. A finished part that joins the rest (`joins`: a drawer) is "put in place", its caps and
  knobs go on first; `turned` = only turned, so nothing is marked as new. `web/src/viewer/trips.js` measures each way in with
  turned boxes and mends it. Split = `subsOf(step).length > 1`. Viewer option `split` is on for the build screen only
  (landing, render page and xcheck show whole steps). After a rule change run `npm run substeps` (counts, titles) and
  `npm run audit3d` (also follows boards inside sub-steps), in a worktree with its WEB_PORT, else they test the main copy.
  Step panel (25 Dec 2026, user test: too much to read): one action line, warning (at the start of the step and at the
  sub-step it is about), part tiles, tools, then notes; the full text, tip and manual page wait in one fold (`#full`).
  `web/src/notes.js` finds what the text says and the action line does not and gives it to its sub-step, word for word; it
  leaves out only plain placing text, repeats and advice without a must, and nothing in a text that is not English. Read
  aloud: `web/src/speech.js` (words, pure) and `web/src/readaloud.js` (browser voices; an online voice only after a yes,
  `bi-read-online`). Keys V and S.
  Finishes (25 Dec 2026, user test: "why does it not look like mine?"): optional guide field `finishes` = the colours a
  product comes in; format, tones and which part takes which colour in `web/src/finishes.js`, grain in `web/src/grain.js`,
  materials in `web/src/viewer/finish3d.js` (`Viewer.setFinish`), the choice "What colour is yours?" in `web/src/finish.js`
  (localStorage `bi-finish-<id>`). Without finishes and without a choice the view is as before. A listed colour is
  applied by itself only when the manual pictures it (`shown`) or it is the only one listed (27 Dec 2026: sold in one
  colour, so the piece is shown in it). A look has a `color` (a front in the 3D view shows about this value, so take it from a
  lit front in a shop photo), a drawn `grain` (also sawn, wild, concrete, weave) and `relief` (the same pictures as a bump
  map: embossed foil, sawn oak, cloth). `parts` may give metal and upholstered parts their own look; a piece of sheet metal
  only gets the metal colours (`finishKind`). 29 of the 36 library guides hold the colours their shops list; for the
  others no product page was found. Lookup: `server/finish-lookup.js` (one web search, only its
  addresses are used), `server/safe-fetch.js` (public addresses, robots.txt, limits), `server/product-page.js` (right product
  or none; colour names only). `FINISH_LOOKUP=1` runs it after each scan (off by default); by hand:
  `node scripts/finishes.mjs <id> --url <page> | --search | --file <json> [--apply]` (a file = a hand-checked list, replaces all).
  Tools (19 Dec 2026, `web/src/tools.js`): the parts check starts with the manual's tools to tick off (guide `tools`; a tool packed
  in the box as a part, such as an Allen key, comes first with its number and replaces the "(supplied, K)" line). Every step and
  sub-step shows a "Tools" line. A step's own `tools` (the prompt asks for the manual's tool pictures per step) wins, except that
  screws, bolts and nails always keep their tool (20 Dec 2026: manuals often draw no tool in a step that drives 12 screws); without it
  they are worked out, naming only tools the manual lists: Allen bolt → Allen key, screw → screwdriver (Phillips first), cam locks
  turned → screwdriver, nail → hammer, dowels → hammer only where the manual taps them in, cam screws only when the part's
  name/look says cross head or hex socket ("by hand" in the step: none), plus tools the step's words name (not "do not use a drill")
  and the drill at `scene.wall_step`. Lines to the holes: every small piece new in the sub-step gets a dashed line from its hole
  straight out, as a paper manual draws it (Viewer option `paths`, build screen only; 3D lines on the piece's board, so boards in
  front hide them; the Labels button hides them too). Close-ups look at the holes at 35°, so the lines do not shrink to dots.

## Guide format (summary; full spec in web/src/guide.js)
Millimetres. World axes: x = left→right, y = up from the floor, z = back(0)→front, finished piece seen from the front.
- Top level: `product` (title shown), `company` (maker as printed, else null), `furniture` (its own name and what it is,
  "HEMNES chest of 8 drawers"), `summary`, `people`, `time_minutes`, `tools`. company/furniture added 27 Nov 2026 (older guides: null).
- `parts`: `{ "A": {name, qty, kind:"panel", size_mm:[x,y,z], look}, "101": {name, qty, kind:"dowel", look} }`
- `panels`: one per physical board: `{key, part, pos:[centre], rot:[deg], step}`. `step` = when it reaches its final place.
- `hardware`: one per physical piece: `{part, panel, at:[point on panel surface, panel coords], dir:"+x".."-z", step, turn_step?, roll?, measure?}`
  `measure: [{edge:"+z", mm:37}]` (14 Dec 2026) = a distance the manual prints from the board's edge to `at`. It wins over the
  estimate: normalizeGuide moves the piece there (a fitting takes its own screws along). The build screen draws it as a
  black dimension line with the number, in the step the piece goes in; "Sizes" button (key M, only on steps that have one)
  turns it off. Screws on a shaped fitting sit on the fitting, not under it (Viewer.js): on top of the material that
  rests on the board along the screw's line and what lies on it without a gap, never on a part that stands off it (21 Dec
  2026: castor screws sat on top of the wheels; runner screws now sit on the runner's base, under its sliding rail).
  Only a fitting already there when the screw goes in counts (21 Dec 2026: LINE 2L's joining screws, driven in step 9,
  stood out of the base once the feet came in step 10). A joining screw driven through its board into another board's
  edge (`intoEdge` in guide.js: own board 12 mm or more, long enough to reach past it, no fitting, no washer) sits
  flush in a countersink, as manuals draw it; a cover cap sits on it there. 25 screws in 6 of 30 guides (21 Dec 2026).
  A traced fitting put on later never covers the head of a screw that joins its board to another board in that face
  (`clearHeads` in guide.js, normalizeGuide): the screw moves the least that clears it, at most 25 mm, along the board it
  goes into (along an edge, never across it), staying on both boards and clear of other pieces; a screw with `measure`
  stays. 21 Dec 2026: LINE 2L's back joining screws peeped out from under the feet (2 screws in 30 guides, 10.5 mm).
- `holes`: extra pre-drilled holes `{panel, face, at, d}` (hardware holes are added automatically)
- `steps`: `{title, text, need:[[id, qty]], tools?, tip, warn, confidence, page}`. Step 0 (parts check) is implicit.
  `tools` (19 Dec 2026): names from the top-level `tools` (or a packed tool's part id) that the manual shows in that step; left
  out in older guides, where the build screen works them out.
- `scene.wall_step`: shows a wall from that step (wall-fixing)
- Shaped parts (29 Oct 2026): a `panel` part may have `shape`: primitives `box` (with corner radius `r`), `cyl` (rod/taper),
  `tube` (bent tube along a path, centre line), `plate` (any outline, extruded), `sphere`; each with `mat`
  (wood/hardboard/metal/black/white/fabric/plastic) and `color`. `normalizeGuide` computes size_mm from the shape and
  re-centres it (moves pos and hardware `at` to match). Hardware on shaped parts is not snapped to a box face.
- More shapes (1 Nov 2026): `lathe` (profile spun round an axis), `shell` (thin dome), `sweep` (any cross-section along a path),
  `blades` (fan blades), `grille` (domed wire guard). Test guide `fantest`: removed 27 Dec 2026, copy in `server/data/deleted-2026-12-27/` (lead's computer).
- Hardware kinds added (4 Nov 2026): `knob`, `foot`, `cap`; an unknown kind or "other" is read from the part's name
  (`KIND_WORDS` in guide.js). Hardware parts may have a `shape` (standing on the surface, +y out of it), e.g. drawer runners.
  Which way its x and z lie (20 Dec 2026, `shapeToBoard` in guide.js, used by the viewer and the check): they keep the
  board's own axes where they can (front/back face: x across, +z down on +z and up on -z; side face: z front to back,
  +x down on +x and up on -x; underneath: x reversed); `roll` turns it about dir. Before this the format did not say, and
  the viewer stood ANDREA's bar handles on end. Check `fitting-turned` (warn): the screws that hold a shaped fitting only
  go through it after a quarter or half turn; autofix tries those turns.
  The check gives an error for a part with no name and no kind, and a warning for fixings used in steps but never placed.
- Hardware kinds added: `allen_bolt`, `washer`, `nut`; hardware parts may have `len_mm` / `d_mm` (drawn to size, also in
  the actual-size view). A washer at the same panel/at/dir as a screw is stacked under its head.
- Cup hinges (20 Dec 2026, after Astra drew ANDREA's hinge differently in every scan): kinds `hinge` (at = cup centre on
  the door's inside face; the door gets its 35 mm hole) and `hinge_plate`, always the ready-made Blender model, never a
  traced shape (normalizeGuide drops it). The part's `style` picks the form the manual draws (`STYLES`, from fittings-data.js):
  hinge `mount` slide-on|clip-on, `flange` plate|round; plate `mount`, `plate` cross|straight. They turn themselves
  (`fittingQuat`, roll unused): the arm to the door's nearest edge, the plate's back away from the side panel's nearest
  edge. The viewer slides the hinge's arm sideways onto its plate in the finished piece, so full-overlay and inset doors
  both look right. The model follows ANDREA's step 9 drawing (20 Dec 2026): cup and ears one pressed shell with
  countersunk holes, a folded arm with its links and adjusting screw, a plate with a raised slide rail and a clamp screw.
  The scanned ANDREA guide `7c5f26a510b7` uses it (its traced hinge and plate were turned into these kinds).
- Kits that go into other furniture (25 Nov 2026, first seen on a BESTÅ drawer-runner kit): a part with `in_box: false` is
  furniture from another box the manual works on (cabinet, drawer, shelf). The viewer draws it see-through with its outline,
  keeps it off the floor layout and out of "Check the box", the All parts drawer and the tags; at step 1 it simply stands
  there, a later one comes in from the front at its step. A name saying "not included" / "for reference" sets the flag.
  `fitting: true` on a panel part (runner, rail, rod drawn as a placed part) lists it with the fittings (`isBoard`, `inBox`
  in guide.js); set automatically for such names when the shape is metal or plastic.
  Check codes: `step-empty` (warn: nothing arrives, moves or turns in the step) and `plain-fitting` (warn: a special
  bracket drawn with the stand-in angle model). The prompt's "EVERY STEP SHOWS SOMETHING" and "FITTINGS WITH THEIR OWN
  FORM" sections ask for both; the repair prompt says how to fix them (add other-box parts, never move a part to a step
  where the manual does not fit it).

## Models
- Manual reading: `claude-opus-5-5` (env `CLAUDE_MODEL`) when no SCAN_* model is set. Since 26 Dec 2026 the team scans with
  `anthropic/claude-opus-5.6` through OpenRouter (`SCAN_MODEL`, `SCAN_REASONING=high`): on LINE 2L it cost half of
  `openai/gpt-6.3-astra` ($0.89 against $1.79) with no wrong step found, on HEMNES (52 pages) both were about equal ($2.98 and
  $2.99). OpenRouter refuses a scan unless the credit left covers the longest possible reply (about $3.10 for HEMNES).
- Ask box: `claude-haiku-5-5` (env `CLAUDE_ASK_MODEL`)
- SDK: `@anthropic-ai/sdk` 0.60, `messages.stream` with base64 images. Three.js 0.160, Vite 5.
- Other models (4 Nov 2026): `server/ai.js` wraps Claude and any OpenAI-compatible API (Kimi, OpenRouter, Qwen).
  Set `SCAN_BASE_URL`, `SCAN_API_KEY`, `SCAN_MODEL` (optional `SCAN_REASONING`) to read manuals with it. Those models get no
  PDF `document` block: the 400 triggers the browser's PDF→JPEG fallback. Ask box stays on Haiku when a Claude key exists.
  Every call's tokens and price are logged and saved in the guide as `cost: {usd, calls:[{pass, model, input, cached, cacheWrite, output, usd, source}]}`
  (`source`: "provider" = OpenRouter's own charge, "estimate" = tokens × `PRICES` in server/ai.js; override with `SCAN_PRICE`).

## Known limit (27 Oct 2026)
First real scan was a desk fan (video, 14 frames). Step text was good; the 3D was useless because the format only
knows boxes (`panel`) plus furniture hardware. Round/domed/bladed parts (grilles, blade, motor) became boxes, and
joins like "slide onto shaft", "screw on a ring nut", "twist-lock onto base" can't be expressed. Fix options:
(a) keep scope to flat-pack and tell the user when a manual is not flat-pack; (b) add part shapes made of primitives
(cylinder, disc, ring, dome, blades, box) + axis-based joins. Steps 9–13 of the fan guide were usage, not assembly.

Chair test (29 Oct 2026): hand-made TR-92 guide (`shapetest`, removed 27 Dec 2026, copy in `server/data/deleted-2026-12-27/`) renders as a real chair.
Still missing: hinges, drawer runners, sliding-door rails, moving joints (swing/slide/fold), sub-assemblies.

## Next steps (in order)
1. Get the owner's real manual (photos per page are better than video) and run a scan. Compare the result step by step with the paper.
2. Fix accuracy, most likely in this order: prompt wording and examples in `server/prompt.js`; a two-pass pipeline
   (pass 1: parts and hardware inventory + step text; pass 2: 3D positions using pass 1 as fixed input);
   ~~a validation pass~~ (done 26 Oct 2026, `web/src/check.js` + repair pass; untested against real AI output); a review/edit UI to correct a guide by hand.
3. Optional: send the original manual page next to each step (`page` field) so users can compare.
4. Later: import manufacturer CAD data instead of estimating geometry from drawings (exact 3D).

## Conventions
- Plain JS (ES modules), no framework. Keep the guide format the single source of truth: viewer behaviour comes from data.
- UI copy: plain, short, active voice. Marker yellow (`--accent`) is reserved for "new in this step".
- Do not use IKEA branding or trace IKEA manual artwork in the product. Keep it brand-neutral.
- Test the 3D view with Playwright + `--use-gl=swiftshader` screenshots at a few steps (desktop 1280×860 and phone 390×844).
