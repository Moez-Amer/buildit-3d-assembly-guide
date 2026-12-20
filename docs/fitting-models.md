# Fitting models

A fitting model is one ready-made 3D model for one kind of special fitting (a cup hinge, a drawer runner), with
settings. Scans use it instead of tracing the fitting from boxes and cylinders, so the same fitting looks the same in
every guide and looks like the part in the person's hand.

## The idea

- **Match first.** The scan gets the list of models (`familyLines()` in `web/src/fittings.js`, part of
  `server/prompt.js`). It uses a model only when the outline, the hole pattern and the size match the drawing. If none
  matches, it traces a shape as before. It never takes the nearest model: a wrong fitting is worse than a rough one.
- **One model per kind, with settings.** Fittings of one kind are not identical from maker to maker. The differences
  are handled at three levels:
  - **forms**: the visible differences a person checks to tell the parts apart (a clamp screw or a clip, a cross plate
    or a straight one). The model has one piece per value; the part's `style` picks them. The first value is the
    default.
  - **sizes**: numbers the manual prints. `len` stretches a long model (`len_mm`), `d` scales a round one (`d_mm`).
  - **fine detail** (rivets, pressings, exact curves) is ignored. It does not help anyone tell the parts apart.
- **Missing models are built, then picked by a person.** `scripts/fittings.mjs` lists the fittings the saved guides
  still trace, asks the scan model to write Blender code for one from the manual's pages, checks and renders each try in
  a sandbox, and puts a try into the models only when a person approves it.

## Where things are

| File | What it holds |
|---|---|
| `web/src/fittings-data.js` | The catalogue: one entry per model (label, noun, looks, turns, forms, sizes, place, source). Plain data, rewritten by `approve`. |
| `web/src/fittings.js` | Reads the catalogue for the format, the viewer, the check and the prompt: `STYLES`, `styleOf`, `formMatches`, `pieceFit`, `familyLines`. |
| `assets/blender/hardware.py` | The basic hardware and the cup hinge and plate. Loads every model in `assets/blender/fittings/` and exports `web/public/models/hardware.glb`. |
| `assets/blender/fittings/<kind>.py` | Models picked with `approve`, one file each, with a `build()` function. |
| `assets/blender/lib.py` | The Blender helpers every model uses (`prism`, `revolve`, `turned`, `Press`, `kind`, ...). |
| `assets/blender/fitting_try.py` | Runs one try in Blender: checks, pictures, `model.glb`, `result.json`. |
| `assets/blender/fitting-brief.md` | The words the scan model gets with the manual's pages. |
| `server/fittings-tools.js` | The pure parts of the pipeline: the missing list, the brief, the code check, the sandbox command, `useFamily`. |
| `tests/fittings.test.mjs` | Tests for all of the above, including the sandbox. |

## How a model is built

The frame is the viewer's (y up), in millimetres, with the origin on the board's surface where the fitting sits.

- A model that does not turn itself lies like a traced shape (`familyAxes` in `web/src/guide.js`): its +x points out of
  the surface; on a side, top or bottom face +z runs from the back of the piece to its front; on a front or back face
  +z runs down (front) or up (back). A part's `roll` turns it about `dir`.
- A model that turns itself (`turns: "self"`: the cup hinge and its plate) is turned by the viewer from where it sits
  (`fittingQuat` in `web/src/viewer/parts3d.js`).
- Each piece has a role, the key of `kind()`'s parts dict before any `:form`:

| Role | What the viewer does with it |
|---|---|
| `head` | scales evenly with `d_mm / d0` |
| `shaft` | stretches along x with `len_mm / l0`, across with `d_mm / d0` |
| `mid` | grows along the model's length axis (`along`, default x) by `len_mm − l0` millimetres, so it meets the ends |
| `end_a`, `end_b` | keep their size and move with the low / high end of that length |
| `body`, `arm` | keep their size (`arm`: the viewer slides a hinge's arm onto its plate) |

- A long model has its origin in the middle of its length and passes `l0` and `along` to `kind()`, which also saves the
  drawn length of the `mid` pieces (`m0`).
- A form's pieces are keyed `"role:choice=value"` (several joined by `&`); pieces without a form are in every form.
- Materials are names only (`zinc`, `steel`, `dark`, `black`, `plastic`, `beech`); the viewer swaps in its own.
- At most 2,000 triangles per form: hundreds of fittings can be on screen at once on a phone.
- The screws that hold a fitting are separate hardware entries. The model draws their holes, not the screws.

## The commands

```bash
node scripts/fittings.mjs missing
```
Lists the fittings the saved guides still draw as a traced shape, a stand-in angle bracket, a plain block or a placed
part, grouped by name and sorted by how many guides have them. This is the to-do list.

```bash
node scripts/fittings.mjs build <guide> <part> [--tries 3] [--kind <name>] [--forms "choice=drawn|other"] [--image <file>]... [--dry]
```
Sends the parts list pages, the pages of the steps that use the part (at most 5 pictures), extra `--image` crops and
the brief to the scan model (`SCAN_*` in `.env`, else Claude), several tries in parallel. Each try's code is checked,
run in the sandbox, rendered from four sides (and once per extra form), and listed in
`server/data/fittings/<kind>/<time>-<guide>-<part>/index.html` with its problems, notes, triangles and price.
`--dry` writes only the brief. A guide whose manual is stored as a PDF needs its pages as `--image` pictures.
`--extend <kind> --forms "choice=new"` adds a form to a model in `assets/blender/fittings/`; the old pieces stay.

```bash
node scripts/fittings.mjs try <kind> <code.py> [--guide <id> --part <id>] [--forms ...]
```
The same checks and pictures for code written by hand or a changed try, without any AI call. An `entry.json` next to
the code becomes the catalogue entry.

```bash
node scripts/fittings.mjs approve <kind> <try folder> [--force]
```
The person's pick. Writes `assets/blender/fittings/<kind>.py` and the catalogue entry, builds all models again in the
sandbox from a copy of `assets/blender/`, copies `hardware.glb` into `web/public/models/`, and runs the tests.
Look at the pictures first: the checks cannot see whether it looks like the drawing.

```bash
node scripts/fittings.mjs use <guide> <part> <kind> [--style a=b,c=d] [--len 450] [--copy | --apply]
```
Draws a guide's part from a model: the kind changes, the traced shape and its material go, the form and size are set;
the hardware entries keep their place. Dry run by default, with the check before and after. `--copy` saves a private
copy "(model test)" to look at in the app; `--apply` changes the guide and keeps a backup in
`server/data/fittings/backups/`. A fitting drawn as a placed part (a panel) has no hardware entries and is refused.

Then look at the guide in the app (hard refresh: the browser keeps the old `hardware.glb`), and commit
`assets/blender/fittings/<kind>.py`, `web/src/fittings-data.js`, `web/public/models/hardware.glb` and
`assets/blender/hardware.blend` together.

## What the checks look at

Before the code runs (`checkCode`): it defines `build()`; it imports only `bpy`, `bmesh`, `math` and `mathutils`; no
file, network, process or eval access, no dunder names, no `bpy.ops` file or script operators, no `bpy.app`.

In Blender (`fitting_try.py`): `build()` returns `kind('<kind>', ...)`; only known roles; a piece for every form value
asked for and none for others; only the known materials; no object transforms; at most 2,000 triangles per form; the
size against the traced shape (within 35 % or 6 mm); something stands out of the board; a long model has `along`, `l0`
and a `mid` piece. Notes (not failures): it goes more than 40 mm into the board; no hole near the guide's screws.

## Safety

The code is written by a model, so it never runs outside a sandbox. On macOS `sandbox-exec` denies the network,
denies writes except to the try's own folder and the system temp folder, and denies reads in the home folder except
`assets/blender/` and the try folder. On Linux `bwrap` does the same. Without either, nothing runs. `approve` also
builds the models in the sandbox, from a copy, because the picked code is still model-written.

## Cost

A try sends 3 to 5 manual pages and about 2,500 words of brief (most of it the Blender helpers), and the reply has reasoning, code and a short entry.
With `openai/gpt-6.3-astra` at high reasoning one hinge try cost about $0.80. Each run's price is in `cost.json` in its
folder. `SCAN_MAX_TOKENS` caps the reply.
