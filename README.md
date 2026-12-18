# Buildit

Buildit turns the paper manual of a flat-pack furniture piece into an interactive 3D assembly guide. You photograph
the manual with your phone, or upload photos, a video or a PDF. Claude reads the pages, and the app shows every step
in 3D, with the same part letters and numbers as the paper.

![The build screen: step 5 of the example bookcase in 3D, with the step's instructions and a safety warning](docs/images/build-step.jpg)

## What a guide shows

- **Every step in 3D.** Boards move into place, dowels and screws go in, and cam locks turn. You can turn, zoom and
  replay each step. Parts that are new in a step are marked in yellow.
- **A parts check before you start.** The boards are laid out the way you would lay them on the floor, with a
  checklist to tick off what is in the box.
- **Real-looking parts.** Boards have their hole patterns, and hardware has its real shape, so you can match what is
  on the screen with the parts in front of you. Tap a part to see its letter and name.
- **Actual-size hardware.** After you calibrate the screen once with a bank card, you can lay a real screw on the
  phone to check that it is the right one.
- **Sizes from the manual.** When the manual prints a distance, such as "37 mm" from the front edge, the 3D view
  shows it as a dimension line. The Sizes button or the M key turns the lines off.
- **Plain instructions.** Each step has short instructions, a "take these parts" list, tips and safety warnings.
- **The manual next to the step.** "Compare with the manual" opens the page of the uploaded manual that the step
  comes from. Only the person who scanned it and the team can see the manual itself.
- **Help with a step.** "Stuck on this step?" lets you ask Claude about the step you are on.
- **An automatic check.** Each scan is checked for boards that overlap or float, wrong part counts, and screws that
  point into nothing. A repair pass fixes what it can, and a step that may still be wrong gets a "3D view may be
  wrong in this step" note.

| Parts check | Actual-size view |
|---|---|
| ![The parts check: the boards laid out on the floor and a checklist of every part](docs/images/parts-check.jpg) | ![A cam screw drawn at actual size, with the bank-card calibration below it](docs/images/actual-size.jpg) |

On a phone, the 3D view sits above the step, and the "Done, next step" button stays at the bottom of the screen.

<img src="docs/images/phone.jpg" width="300" alt="The build screen on a phone: the 3D view on top and the step below it">

The website around the guides has an email sign-in, "My guides", a library of public guides
(`#/manuals`), and ratings. Scanning is open only to the team (`ADMIN_EMAILS`) until payments are built. The example
bookcase is open to everyone and needs no account.

![The website's landing page with a live 3D preview of the example bookcase](docs/images/landing.jpg)

## Run it

You need:

- Node.js 22.13 or newer
- a Supabase project: the server stores guides and ratings there and does not start without it
- a Claude API key (https://console.anthropic.com) to scan manuals and use the help box

```bash
npm install
cp .env.example .env
npm run dev
```

In `.env`, fill in at least `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `ANTHROPIC_API_KEY`, and your own email in
`ADMIN_EMAILS`. Without an email service set up, `npm run dev` prints sign-in links in the server log
(`server/data/server.log`) instead of sending them.

- On the computer, open **https://localhost:5173**.
- On a phone on the same Wi-Fi, open the **Network** address that Vite prints, such as `https://192.168.1.23:5173`.
  The browser warns about the certificate the first time, because it is a local, self-signed one. Accept it to
  continue. The phone's live camera only works over HTTPS.

### Set up Supabase

For a new Supabase project, run the files in `supabase/migrations/` in the Supabase SQL Editor, oldest first.
Then check the connection:

```bash
node scripts/test-supabase.mjs
```

This saves a temporary guide, reads it back, compares it and deletes it again. Supabase keeps finished guides and
ratings. SQLite (`server/data/buildit.db`) keeps accounts and sessions, and the uploaded manuals stay on disk in
`server/data/pages/`. [docs/guide-storage.md](docs/guide-storage.md) explains the storage in detail, including
moving older local data.

## Check your work

```bash
npm test                                                  # offline tests (no Supabase or AI calls)
npm run build                                             # production build
node scripts/check-guide.mjs web/public/examples/bookcase.json   # the automatic check on one guide
npm run xcheck -- <guide id>                              # manual page next to the 3D view, for every step
```

`xcheck` needs `npm run dev` running and writes its pictures to `server/data/xcheck/<id>/`. Use it after each scan:
the automatic check cannot see where the 3D view disagrees with the paper.

## How it fits together

```
web/                      Vite front end (plain JS + Three.js)
  index.html              all screens: website, scan, build screen, dialogs
  src/main.js             routing (#/, #/app, #/guide/<id>, #/manuals, #/signin)
  src/landing.js          landing page with the live 3D preview
  src/scan.js             live camera, photo, video and PDF upload, sends the pages to the server
  src/build.js            build screen: step card, parts bench, help box, ratings
  src/guide.js            the guide format and its validation (shared with the server)
  src/check.js            the automatic check (shared with the server)
  src/autofix.js          safe fixes in code before the AI repair pass
  src/edits.js            the small edit lists a repair sends instead of a whole guide
  src/viewer/Viewer.js    3D scene: floor layout, animations, camera, labels, dimension lines
  src/viewer/parts3d.js   3D models of boards, shaped parts and hardware
  src/actualSize.js       true-size hardware drawings with bank-card calibration
  src/manual.js           shows the manual page next to a step
server/
  index.js                Express API: scanning, guides, help box, ratings, library, sign-in
  prompt.js               the instructions Claude gets with the manual pages
  ai.js                   Claude and OpenAI-compatible models, with cost tracking
  pricing.js              price tiers and the AI budget per scan
  auth.js, db.js, mail.js sign-in by email link, SQLite accounts and sessions, email
  guide-store.js          guides in Supabase (rating-store.js: ratings)
supabase/migrations/      database tables for guides and ratings
scripts/                  example generator, guide check, xcheck, library, ratings and migration tools
tests/                    offline tests (npm test)
assets/blender/           hardware models, built in Blender (npm run models)
assets/brand/             the logo for use outside the app
```

### The guide format

Everything the 3D view shows comes from one JSON guide. `web/src/guide.js` has the full spec. Sizes are in
millimetres; x runs left to right, y up from the floor and z from back to front.

- `parts`: every part type with its label from the manual (`A`, `101`), count, kind and board size. Parts that are
  not flat boards (chair frames, legs, round parts, special fittings) get a `shape` built from simple forms such as
  tubes, rods, plates and spheres. Screws, bolts and washers can carry their real length and diameter.
- `panels`: each physical board and where it sits in the finished piece.
- `hardware`: each dowel, screw, cam lock or nail: which board it goes into, where, which way the hole faces, and in
  which step. `measure` holds a distance the manual prints for placing it.
- `holes`: extra pre-drilled holes that help tell boards apart.
- `groups`: boards that are built lying down or on their back, and later stood up together.
- `steps`: the plain-language instructions, with the parts to take, tips, warnings and the manual page.

The viewer works out the rest: the floor layout for the parts check, the order parts move in, camera angles,
close-ups and labels. A guide can come from a scan, be written by hand, or be generated from other data.
`scripts/make-example.mjs` builds the example bookcase this way.

## Settings (.env)

| Variable | Default | What it does |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | | Supabase project and its secret key (server only; never commit it). Required |
| `ANTHROPIC_API_KEY` | | Claude API key, for scanning and the help box |
| `CLAUDE_MODEL` | `claude-opus-5-5` | Model that reads the manual |
| `CLAUDE_ASK_MODEL` | `claude-haiku-5-5` | Model behind "Stuck on this step?" |
| `ADMIN_EMAILS` | | Team emails, comma-separated: they may scan before payments exist |
| `SCAN_ACCESS` | `admins` | `everyone` lets every signed-in person scan |
| `CHECK_REPAIR` | `1` | Repair pass after the automatic check (`0` = off) |
| `RENDER_COMPARE` | off | `1` = render the 3D view and let Claude compare it with the manual |
| `SCAN_BUDGET` | on | `0` lifts the AI cost limit per scan (tests only) |
| `SCAN_BASE_URL`, `SCAN_API_KEY`, `SCAN_MODEL` | | Read manuals with an OpenAI-compatible model instead of Claude |
| `PORT`, `WEB_PORT` | `8787`, `5173` | API and web ports (a second copy of the app needs its own pair) |
| `APP_URL` | | The site's public https address, used in sign-in emails. Required in production |
| `MAIL_FROM` | | Sender address for sign-in emails. Required in production |
| `RESEND_API_KEY` or `SMTP_URL` | | How emails are sent. One is required in production |
| `TRUST_PROXY` | | Number of reverse proxies in front of the server |

`.env.example` lists them all with notes.

## Production

`npm start` builds the app and serves it together with the API on `PORT`. Outside development the server does not
start unless `APP_URL` (https), `MAIL_FROM` and an email service are set.

## More documentation

- [AGENTS.md](AGENTS.md): project rules, team workflow and a detailed tour of the code
- [DESIGN.md](DESIGN.md): the visual design rules
- [docs/guide-storage.md](docs/guide-storage.md): guide storage in Supabase, migration and recovery
- [assets/brand/README.md](assets/brand/README.md): logo files and how to use them
