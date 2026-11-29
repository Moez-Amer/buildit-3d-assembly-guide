# buildit – Input Data Playbook: selecting the 50 test manuals

> **What this file is.** The specification and know-how behind the buildit input data set: 50 furniture assembly manuals (PDF) for the German market. Give this file to a Claude agent and it can **extend** the set (e.g. 5 more manuals), **replace** single rows, **refresh** the existing set or **rebuild** a new one – with the same rules, columns, checks and quality bar. The agent starts by asking what you want (Section 0).
>
> **Owner:** Efe (Input / KPIs / Quality, group 38) · **Built:** 18–22 Nov 2026 · **Last check of links:** 21–22 Nov 2026
> **Companion files in the repo:** `buildit_Test_Set_50_Manuals.xlsx` (the deliverable), `buildit_input_selection.html` / `.pdf` (process report with charts)

---

## 0. Start here (for the agent)

You are helping the buildit team to **find, verify and document furniture assembly manuals** (PDF, German market) that the AI layer and backend use as input. This file is your specification: Sections 1–9 are the rules and know-how, Section 10 is the quality checklist, Section 11 is the current set, Appendix A explains how the set was built and what went wrong along the way.

### 0.1 Your first message: ask what the user wants

Do **not** start searching before the user has answered. Ask in one short message (multiple choice if your interface allows it):

> **What do you want to do?**
> 1. **Extend** – find *N* additional manuals that are not in the set yet
> 2. **Replace** – swap specific rows (e.g. delisted products, no PDF) for new ones
> 3. **Refresh** – re-check the existing set (links, prices, reviews, availability) and fix what is broken
> 4. **Rebuild** – build a completely new set from scratch with the same rules
> 5. **Question** – just answer something about the set or the method (no research)

Then ask the follow-up questions for the chosen mode (0.2). Ask everything in one go, offer sensible defaults, and keep it short.

**Always also ask for the latest Excel file** (`buildit_Test_Set_50_Manuals.xlsx`) for modes 1–3. Section 11 in this file is a snapshot from 22 Nov 2026; the team keeps editing the workbook. Never edit an older version, otherwise the team's newer changes get lost.

### 0.2 Follow-up questions per mode

| Mode | Ask | Defaults if the user does not care |
|---|---|---|
| **1 Extend** | How many (*N*)? Into the test set or the reserve? Any focus (basket, provider group, category, price segment, a specific shop or brand)? Must new items come from shops/brands not yet in the set? | Reserve; fill gaps (0.3); new shops/brands preferred |
| **2 Replace** | Which rows (IDs or row numbers)? Why do they go (no PDF, delisted, wrong market)? Keep the same basket and provider group? New shop/brand wanted? | Same basket + provider group; same ID; replaced item disappears completely |
| **3 Refresh** | All rows or only some (e.g. one shop)? Fix automatically from the reserve, or only report? | All rows; report first, replace only after OK |
| **4 Rebuild** | How many (default 50 + 10 reserve)? Same quotas (Section 3) or different? Exclude everything in Section 11? | 50 + 10; quotas as in 3.3; exclude current set |
| **5 Question** | – | Answer from this file; say when something is not covered |

Also ask once which **shop domains** may be opened in the browser (list in Section 8), unless the user has already approved them.

### 0.3 How to apply the quotas when *N* is small (modes 1 and 2)

The quotas in Section 3 are built for 50. For fewer items:

- **Replace:** keep basket and provider group of the row you replace, so the Quota check stays exact.
- **Extend, N < 10:** do not split by percentages. Fill the **weakest spots** of the current set first and say which ones you chose:
  - thin categories (in the 22 Nov set: sideboard 1, wall unit 1, desks 4, bathroom 1, kitchen 0),
  - German manufacturers and shops with few rows,
  - basket B items with strong, quoted manual complaints.
- **Extend, N ≥ 10:** split by the same shares (baskets 50/30/20, providers 24/56/20, largest-remainder rounding) unless the user wants a focus.
- **New IDs** continue the numbering: `IK-13…`, `RT-29…`, `MF-11…` (reserve: `RS-11…`). Never reuse an ID.
- Re-check "max. 6 per retailer" and update the Quota check targets if the set grows beyond 50.

### 0.4 Working rules for every mode

1. **You need web search and a real browser** (built-in browser or Claude in Chrome). Shop pages, review counts, prices and PDF links often appear only after JavaScript runs. Plain fetch tools are not enough.
2. **Never invent data.** Open every link before writing it down. Never build or guess URLs. If a value is not visible, write `n/a` plus the reason. Mark anything inferred.
3. **Exclude duplicates:** check the user's workbook (and Section 11) before you propose a product.
4. **Work in batches** and report after each one: rows done, quota matrix, status counts, open problems.
5. **Change only what was asked.** When editing the workbook, keep all other cells, formats and formulas; diff old vs. new cell by cell; recalculate (0 errors, Categories check = `OK`).
6. **Deliver links, never PDFs.**
7. **Language:** documents in English; chat in the user's language (the team uses casual German).
8. Before hand-over, run the QA checklist (Section 10).

### 0.5 Prompt templates (the user can paste one of these with this file)

**Extend**
```text
Use the attached playbook as the specification (mode 1 – Extend).
Find [5] additional manuals for the German market that are not in my workbook yet.
Put them [into the reserve / into the test set]. Focus: [none / basket B / German
manufacturers / categories we lack / shops not in the set yet].
Same columns and rules as Section 6. Report what gap each new item fills.
```

**Replace**
```text
Use the attached playbook as the specification (mode 2 – Replace).
Replace rows [24, 25] because [no official PDF]. Keep basket and provider group.
[Use a shop/brand that is not in the set yet.] Remove the old items completely.
Edit my attached workbook and change nothing else.
```

**Refresh**
```text
Use the attached playbook as the specification (mode 3 – Refresh).
Re-check every link, price, review count and availability in my attached workbook.
Report problems first; replace only after my OK. Update "Date checked".
```

**Rebuild**
```text
Use the attached playbook as the specification (mode 4 – Rebuild).
Build a new test set of [50] manuals + [10] reserve for the German market with the
quotas from Section 3.3 [excluding all products in Section 11]. Deliver the workbook
with the four sheets from Section 6. Work in batches and report after each one.
```

---

## 1. Project context

- **buildit** (formerly "Buildwise") is a student project in the TUM course *Foundations and Application of Generative AI* (CITHN2014, WiSe 26/27, group 38).
- **Idea:** buyers scan a QR code on the furniture box. The code opens a website that shows each assembly step of the paper manual in 3D. Claude is the model behind the AI layer.
- **Target market:** classic furniture companies, focus on **Germany**.
- **Why a test set:** the AI layer and backend need a fixed, realistic and varied set of real manuals to develop and evaluate against. It must cover easy and notoriously bad manuals, many furniture types, price levels and manual styles.
- **Hand-over:** the list goes to the AI layer (Moez) and backend (Leon) before the mid-term presentations (week of 7 Dec 2026).

---

## 2. Hard constraints and definitions

| Rule | Value |
|---|---|
| Size | **50 manuals** in the test set + **10 reserve** candidates |
| Format | **PDF only**, official source (no scans of paper copies, no photos) |
| Market | **Germany**: product must be sold to German customers (German shop page, DE variant) |
| Product type | Flat-pack furniture that the customer assembles. No sofas or chairs that arrive assembled. |
| Delivery | Links only (shop page + PDF link), never uploaded PDFs |
| Aggregators | ManualsLib, manuall.de, manua.ls, all-guides etc. are **not** valid final sources. Use them only to learn that a manual exists, then find the official PDF. |

**Definitions used in the sheet**

- **Bought at:** the shop where a German customer buys the product (IKEA, Otto, Mömax, XXXLutz, JYSK, …).
- **Made by:** who makes the product or is legally responsible for it. Since Dec 2024 the EU GPSR obliges shops to name the "Hersteller bzw. in der EU ansässige verantwortliche Wirtschaftsakteur". Read it from the product page. Note: for XXXLutz/Mömax own brands this is **BDSK Handels GmbH & Co KG**, the legal entity, not necessarily the factory.
- **Provider group:** the quota bucket, one of `IKEA` · `German retailer` · `German manufacturer`.
  - *German retailer* = the retailer's own brand, or a non-German supplier sold by a retailer in Germany (e.g. FORTE from Poland at Otto). Foreign chains active in Germany (JYSK, BoConcept) also count here.
  - *German manufacturer* = a product of a **German manufacturer brand** (FMD, Rauch, Wiemann, Germania, Borchardt, Schildmeyer, PAIDI, Ehrenkind …), even when it is bought via Otto/Baur or a dealer. German manufacturers rarely sell direct, so "bought via a big retailer" is normal.
  - Known inconsistency in the current set: Wimex (RT-05, RT-06, via Otto) and Stralsunder (RT-07, via Roller) are German manufacturer brands but sit in the retailer group, because they were collected in the retailer batch. A clean re-run should apply the rule above; that moves 3 items and needs 3 swaps to keep the 28/10 quota.
- **Product page:** the shop page of the product: proof it is sold in Germany, plus price and reviews.
- **Manual PDF:** direct link to the PDF file.
- **Buy link:** where the product can be bought **now**. Usually the same URL as the product page; differs when the product moved or is only sold elsewhere or as a set.
- **Status values (exactly these):** `Found official` · `Found aggregator` · `Not found – search further`. The final set should have 50 × `Found official`.

---

## 3. Selection design

### 3.1 Why the IKEA cap (market data)

IKEA is the easiest source by far (every manual online, huge review counts), so without a cap the set would be IKEA-heavy and unrepresentative. Rough German furniture retail revenues 2023 (EHI Retail Institute ranking, rounded; market volume per Statista ≈ €34.2 bn):

| Retailer group | Revenue 2023 (DE) | Share of €34.2 bn |
|---|---|---|
| IKEA | ~€6.4 bn | ~19% |
| XXXLutz group (incl. Mömax, POCO) | ~€4 bn | ~12% |
| Otto (furniture) | ~€2.1 bn | ~6% |
| Höffner group | ~€1.7 bn | ~5% |
| JYSK | ~€1.2 bn | ~4% |
| Porta group | ~€1.1 bn | ~3% |

Source: EHI/Statista figures as collected on 21 Nov 2026. Re-check before you quote them in a report; they are approximations.

**Decision:** IKEA share **20–25%**, slightly above its ~19% market share because its manuals are easy to get. Final: **12 of 50 = 24%**.

### 3.2 Three baskets

| Basket | Purpose | Share | Count |
|---|---|---|---|
| **A – Market-relevant** | Products many Germans actually build: bestsellers, high review counts | 50% | 25 |
| **B – Known difficult** | Products with documented complaints about the manual ("Anleitung ist eine Katastrophe", wrong pictures, missing steps) | 30% | 15 |
| **C – Variety / edge cases** | Unusual manual styles, categories, mechanisms: multi-manual builds, one manual for many variants, text-heavy safety pages, wall mounting, lighting, bunk beds | 20% | 10 |

### 3.3 Provider quota and the basket × provider matrix (target = final)

| Basket | IKEA | German retailer | German manufacturer | Total |
|---|---|---|---|---|
| A | 6 | 14 | 5 | 25 |
| B | 3 | 9 | 3 | 15 |
| C | 3 | 5 | 2 | 10 |
| **Total** | **12 (24%)** | **28 (56%)** | **10 (20%)** | **50** |

Extra rule: **max. 6 items per retailer** (by "Bought at") among the retailer group, so no single shop dominates.

### 3.4 Diversity dimensions to check (not hard quotas)

- **Category:** wardrobes, chests of drawers, chests/cabinets with doors, cabinets (incl. shoe, wall-hung, bathroom mirror), shelves, desks, beds (frame, day-bed, loft, bunk, upholstered with storage), sideboards, wall units. Avoid >30% in one category; wardrobes ended at 13/50 (26%).
- **Price segment:** Budget < €100 · Mid €100–300 · Upper > €300. Final: 15 / 25 / 10.
- **Manual style:** wordless (IKEA-style) vs. drawings with text, multilingual safety text, one manual for many variants, several manuals per product, single poster page.
- **Length:** 3 to 140 pages.
- **Complexity:** Low / Low–Medium / Medium / Medium–High / High, always with a short basis.

---

## 4. Evidence rules (popularity and difficulty)

**Popularity evidence (basket A especially)** – in this order of preference:
1. Review count + rating on the German shop page, e.g. `8,268 reviews, 4.7/5 on IKEA.de`.
2. Shop badges ("Sehr beliebt", "Bestseller") or listing-level review counts.
3. If nothing is shown: `n/a – <shop> shows no reviews`. Never estimate.

**Difficulty evidence (basket B must have it):**
- A **verbatim short quote** from a real customer review about the manual + where it is from + a link, e.g. `Review: "Die Aufbauanleitung ist eine Katastrophe!" (Otto reviews)`.
- Shop review summaries count, with the number of mentions, e.g. Baur: `"Schwierige oder unklare Montage/Teile nicht eindeutig gekennzeichnet" (7 mentions)`.
- A shop's own assembly rating counts only as weak evidence (e.g. BoConcept "Höherer Montageaufwand", level 4 of 5). Say so.
- `–` when there is no difficulty evidence (fine for A and C).
- **Prefer shop reviews over forums.** Some forum posts (e.g. hausbau-forum) looked machine-generated; do not use them as sole evidence.

**Complexity + basis** format: `<level> – <reason>`, e.g. `High – 6 drawers; reviews report wrong pictures and missing steps`.

---

## 5. Source rules (non-negotiable)

1. Open every link before entering it. Never construct or guess URLs (also no "ASIN → amazon.de/dp/…" guesses without opening).
2. Never estimate numbers. Prices, review counts and pages only as seen. Otherwise `n/a`.
3. Official PDF only: hosted by the shop, the manufacturer, or an authorised dealer (e.g. Möbel Karmann hosting the maker's PDF).
4. Use the **German variant** of the product and of the manual (IKEA has different article numbers per country).
5. Record the date checked. Prices and availability change daily (the price column header carries the date).
6. If something is inferred, say so in the cell (e.g. "match via PDF ID", "inferred from spare-parts link").
7. Re-check availability at the end. Several products disappeared or changed during one week of work.

---

## 6. Deliverable: workbook structure

File `buildit_Test_Set_50_Manuals.xlsx`, four sheets.

### 6.1 Sheet "Test set" – columns A–U (one row per manual, header in row 1, rows 2–51)

| Col | Header | Content / allowed values |
|---|---|---|
| A | ID | `IK-01…IK-12`, `RT-01…RT-28`, `MF-01…MF-10` (IKEA / retailer / manufacturer) |
| B | Basket | `A` / `B` / `C` |
| C | Product name | Shop name + key variant (colour, size) |
| D | Article no. | Shop article number (as text, keep leading zeros/apostrophe) |
| E | Category | e.g. `Wardrobe`, `Chest of drawers`, `Chest / cabinet`, `Cabinet`, `Cabinet (shoe)`, `Shelf`, `Desk`, `Bed (frame)`, `Bed (day-bed)`, `Bed (bunk)`, `Sideboard`, `Wall unit (modular)` – the Categories sheet counts with wildcards (`Wardrobe*`, `Bed*`, `Cabinet*` …) |
| F | Bought at | Shop name; for manufacturer rows e.g. `Otto (manufacturer brand)`, `Baur (manufacturer brand)`, `Ehrenkind (direct)`, `Möbel Karmann (dealer)` |
| G | Made by | GPSR maker/legal entity, or `n/a – not stated` |
| H | Provider group | `IKEA` / `German retailer` / `German manufacturer` |
| I | Price (€) on the <date> | Number, 2 decimals, or `n/a` |
| J | Price segment | `Budget` / `Mid` / `Upper` / `n/a` |
| K | Manual style | e.g. `Wordless; digital`, `One manual for several variants`, `Two-part manual`, `Multilingual text section, then drawings` |
| L | Pages | Counted from the PDF; multi-manual: `72 (3 manuals: 36 + 16 + 20)` |
| M | Complexity + basis | `<level> – <reason>` |
| N | Popularity evidence | See Section 4 |
| O | Difficulty evidence | Quote + source, hyperlinked; or `–` |
| P | Product page | Display text = shop name, hyperlink = URL |
| Q | Manual PDF | Display text e.g. `PDF AA-1823127-9`, `PDF (Baur)`, hyperlink = PDF URL |
| R | Status | One of the three status values |
| S | Buy link | Display text = shop (+ note), hyperlink = URL where it can be bought now |
| T | Why selected | 1–2 sentences: why this product, what it tests |
| U | Date checked | Date (`yyyy-mm-dd`) |

Formatting used: Arial, row height 28, header row with filter (A1:U1), hyperlinks as display text (not raw URLs). Yellow fill = "check again"; red fill = "to be replaced".

### 6.2 Sheet "Quota check" (formulas, no hard-coded numbers)

- Basket × provider matrix with `COUNTIFS('Test set'!B:B, basket, 'Test set'!H:H, group)` + totals + a target row (Section 3.3).
- Status counts: `COUNTIF('Test set'!R:R, "<status>")` for the three status values.

### 6.3 Sheet "Reserve"

Same columns as Test set (IDs `RS-01…RS-10`) with backups per basket/provider. Used to replace items quickly.

### 6.4 Sheet "Categories"

- Category groups counted with wildcards, e.g. `COUNTIF('Test set'!E:E,"Wardrobe*")`, split by basket and provider, a total row and a check cell (`OK` if the total = 50, so every manual is counted once).
- Price-segment table (Budget / Mid / Upper / Unknown) by basket.

---

## 7. Full build process (mode 4; use the matching steps for modes 1–3)

| Step | What | Output / check |
|---|---|---|
| 1 | **Agree rules** with the user: size, baskets, quotas, IKEA cap, PDF only, links only | Short written rule set (Sections 2–3) |
| 2 | **Market check** for the provider mix (Section 3.1) | Cap justified with numbers |
| 3 | **Confirm the task** (prompt templates in Section 0.5) | User OK |
| 4 | **Batch 1 – IKEA (12):** pick bestsellers (A), products with documented manual complaints (B), unusual builds (C); take DE article numbers; review counts via the IKEA search data (Section 9.2) | 12 rows, all `Found official` |
| 5 | **Batch 2 – retailers (28):** max. 6 per shop; web search for candidates, then the browser on each product page for PDF link, price, reviews, GPSR maker | Quota check after the batch |
| 6 | **Batch 3 – manufacturers (10):** German brands sold via Otto/Baur/dealers or direct | Quota check |
| 7 | **Reserve (10)** spread over baskets and providers | Reserve sheet |
| 8 | **Fill gaps:** "Made by" from GPSR, prices + segment, pages counted from each PDF (Section 9.1), real review counts | No `n/a` that could be found |
| 9 | **Availability pass:** open every product page again; replace delisted items from the reserve or with new finds | Status counts = 50 × `Found official` |
| 10 | **Buy link column** next to Status; verify each shop page still sells the item | Column S filled |
| 11 | **Summary sheets** (Quota check, Categories) with formulas only; recalculate; check = `OK` | 0 formula errors |
| 12 | **Document the process** (HTML/PDF report with KPIs, charts, fix log, open points) | Report file |

Report progress after every batch: rows done, quota matrix, status counts, open problems.

---

## 8. Per-source playbook (German shops, state Nov 2026)

| Source | Where the PDF is | Reviews / price | Notes and traps |
|---|---|---|---|
| **IKEA** (ikea.com/de/de) | Product page → "Montageanleitung"; files under `ikea.com/de/de/assembly_instructions/<slug>__AA-<no>.pdf` | Search data endpoint (Section 9.2) gives price, `ratingCount`, `ratingValue` | Use **DE** variants and DE PDFs (CH/AU/US links differ). Big products have several PDFs (NORDLI 3, SMÅSTAD 3) – count all pages. MALM chests disappeared from IKEA.de during the work. |
| **Otto** (otto.de) | `d.otto.de/files/<uuid>.pdf` (linked on product page) | `otto.de/kundenbewertungen/<articleId>` | **Blocks automated browsers** (HTTP 400 "Entschuldigung"). Workaround: **Baur**, same Otto Group, often the same item as `baur.de/p/AKLBB<ottoId>`. Otto links could not be re-checked automatically – flag them. |
| **Baur** (baur.de) | Product page → accordion **"Downloads"** → "Aufbauanleitung" → `bilder.baur.de/v1/static/<hash>(.pdf)`; only appears after clicking the accordion | `reviewCount`/`ratingValue` in page JSON; **"Das sagen die Kunden" AI summary** with counted pros/cons (great difficulty evidence) | Availability as "kommt in X Wochen". Search `baur.de/s/<brand>` lists product IDs (`AKLBB…`). |
| **XXXLutz** (xxxlutz.de) | `xxxlutz.a.bigcontent.io/v1/static/<id>/<file>.pdf` | Reviews on product page; availability via `schema.org/InStock` in HTML | Own brands (Carryhome, Mid.you, hom'in) → Made by = BDSK Handels GmbH & Co KG. Marketplace items (e.g. Decortie) carry the partner's own document. |
| **Mömax** (moemax.de) | `moemax.a.bigcontent.io/v1/static/<id>/<file>.pdf` | Same platform as XXXLutz | Brand "Based" = Mömax own label (BDSK). Some items have two documents (manual + sheet). |
| **POCO** (poco.de) | `static.poco.de/static/media/…/<no>-.pdf` | Few reviews | Made by = Poco Einrichtungsmärkte GmbH. |
| **JYSK** (jysk.de) | `cdn1.jysk.com/ttr/ai/<no>.pdf` / `cdn4.jysk.com/…` | Review counts on product page (no schema rating) | Pages render via JS; long iframe sweeps stall – do items one by one. |
| **Roller** (roller.de) | `roller.de/medias/sys_master/…/<articleNo>-xxxx.pdf` | Often no reviews | One manual may cover a whole modular combination. |
| **Check24 Möbel** (moebel.check24.de) | `cdn.moebel.check24.de/docs/<3 chars>/<id>-<hash>.pdf` | Reviews on product page | **Trick:** the first part of the PDF file name is usually the **Check24 product ID** → `moebel.check24.de/product/<ID>` (open it to confirm!). Products get renamed (Atria → "skølm Atria"; #60159 → "HWC-A27"), so search by name fails. Availability changes fast. |
| **Höffner** (hoeffner.de) | **No PDFs on product pages** | Reviews + review summary | Avoid for this task; two Höffner items had to be dropped. Pages 404 when delisted although series pages still link them. |
| **BoConcept** (boconcept.com/de-de) | Product page links the PDF (`assets.boconcept.com/<guid>/<file>.pdf`, same file as `p3.aprimocdn.net/boconcept/…`); full list under `/de-de/kundenbetreuung/montageanleitungen/<category>/` | **No customer reviews** | Page JSON has `assemblyDifficultyLevel`: 10 = keine Montage, 20 = einfache, 30 = mittlere, 40 = höherer Montageaufwand, 50 = komplexe Montage. Many items arrive assembled (level 10) – skip those. Manuals often cover several models. |
| **Hornbach** (hornbach.de) | `media.hornbach.de/hb/installationmanual/as.<id>.pdf` (+ datasheets) | Rating/count in listing; review texts need BazaarVoice consent (do not accept consent banners without the user) | Kitchen/bath ranges. Manufacturer origin not always stated (Flex-Well: German origin could **not** be verified → rejected as "German manufacturer"). |
| **Lidl** (lidl.de) | Product page "Anleitungen & Downloads" → `lidl.de/assets/<id>.pdf` | Usually no reviews | Sells German brands (Schildmeyer, Held Möbel) – useful for new channels. |
| **Ehrenkind** (ehrenkind.de) | `ehrenkind.de/cdn/shop/files/…Montageanleitung….pdf` | No reviews | Direct-to-consumer German manufacturer. |
| **Möbel Karmann** (dealer) | `moebel-karmann.de/…/<maker>/…pdf` | – | Hosts maker PDFs (Germania, Mäusbacher); products there may be discontinued → check a current listing elsewhere. |
| **Aggregators** (ManualsLib, manuall, all-guides) | – | – | Only to discover that a manual exists or its model number. Never as final link. |

Domains that needed browser approval: ikea.com, otto.de, d.otto.de, baur.de, bilder.baur.de, xxxlutz.de, xxxlutz.a.bigcontent.io, moemax.de, moemax.a.bigcontent.io, poco.de, static.poco.de, jysk.de, cdn1.jysk.com, cdn4.jysk.com, roller.de, moebel.check24.de, cdn.moebel.check24.de, hoeffner.de, ehrenkind.de, boconcept.com, p3.aprimocdn.net, hornbach.de, media.hornbach.de, lidl.de, amazon.de (only for an availability check).

---

## 9. Techniques (copy-paste)

### 9.1 Count pages of a PDF in the browser

Navigate the tab to the PDF host first (same origin, otherwise CORS blocks the fetch), then run:

```js
// Counts pages incl. PDFs 1.5+ with compressed object streams.
const buf = new Uint8Array(await (await fetch(location.href)).arrayBuffer());
const lat = new TextDecoder('latin1').decode(buf); let txt = lat;
const re = /stream\r?\n/g; let m; const chunks = [];
while ((m = re.exec(lat))) {
  const start = m.index + m[0].length, end = lat.indexOf('endstream', start); if (end < 0) break;
  const head = lat.slice(Math.max(0, m.index - 300), m.index);
  if (/FlateDecode/.test(head) && /ObjStm/.test(head)) {
    const ds = new DecompressionStream('deflate'); const w = ds.writable.getWriter();
    w.write(buf.slice(start, end)).catch(()=>{}); w.close().catch(()=>{});
    const r = ds.readable.getReader(); let out = ''; const dec = new TextDecoder('latin1');
    while (true) { let x; try { x = await r.read(); } catch(e) { break; } if (x.done) break; out += dec.decode(x.value); }
    chunks.push(out);
  }
  re.lastIndex = end;
}
txt += chunks.join(' ');
({ pages: (txt.match(/\/Type\s*\/Page(?![s\w])/g) || []).length,
   count: (txt.match(/\/Count\s+(\d+)/g) || []).slice(0, 3) })
```

Cross-check with the PDF viewer's "1 / N" display. A naive `/Type /Page` regex returns 0 for modern PDFs – that was a real bug in the first run.

### 9.2 IKEA review counts and prices

`https://sik.search.blue.cdtapps.com/de/de/search-result-page?q=<name>&size=10&types=PRODUCT` (run from an ikea.com tab). Each product has `salesPrice.numeral`, `ratingCount`, `ratingValue`, `pipUrl`. Match the article number before you copy numbers. The HTML search page is not reliable (returns promo items).

### 9.3 Product-page facts with JavaScript

- Review count / rating: `"reviewCount"` and `"ratingValue"` in `application/ld+json` or page JSON.
- Availability: `schema.org/InStock|OutOfStock|Discontinued` in the HTML; or visible "In den Warenkorb" / "nicht verfügbar".
- PDF links: `[...document.querySelectorAll('a')].filter(a => /\.pdf|static|download/i.test(a.href))` – open accordions ("Downloads", "Produktdetails") first.
- Maker: search the page text for "Hersteller" / "verantwortliche Wirtschaftsakteur" / "Produktsicherheit".
- For many pages: `fetch()` same-origin pages in a loop (6–8 in parallel) and store results in `window.__results`, then poll – avoids 45-second tool timeouts.

### 9.4 Verify a match when names differ

When the PDF title, model number or article number does not match the product page 1:1 (renamed products, series manuals), write how the match was made, e.g. "match via PDF ID", "manual covers models 4050, 5430, …". Look at page 1 of the PDF (model drawing, dimensions) and compare with the product dimensions.

---

## 10. QA checklist before hand-over

- [ ] Row count as agreed (50 for the full set), IDs unique and never reused, quotas = target in Quota check, max. 6 per retailer
- [ ] Status: every row `Found official`
- [ ] Every Product page, Manual PDF and Buy link opens; PDF is the German/DE variant
- [ ] Pages counted from the PDF; multi-manual products list all parts
- [ ] Price + date; segment matches the rule (<100 / 100–300 / >300)
- [ ] Popularity: real counts or `n/a – reason`; basket B has a quoted complaint with link
- [ ] Made by from GPSR or marked `n/a` / inferred
- [ ] Categories check = `OK`; recalculated, 0 formula errors
- [ ] Open issues listed (delisted items, unverified matches, sites that could not be checked)
- [ ] Links only – no PDFs uploaded

---

## 11. Final reference set (state 22 Nov 2026)

Status: 50 × `Found official`. Quotas exactly as in Section 3.3. Price segments: 15 Budget / 25 Mid / 10 Upper. Pages 3–140. Links were working on 21–22 Nov 2026; shops change URLs, so re-verify before use.

| ID | B | Product | Category | Bought at | Group | Price € | Seg. | Pages | Product page | Manual PDF |
|---|---|---|---|---|---|---|---|---|---|---|
| IK-01 | A | BILLY Bookcase, white, 80x28x202 cm | Shelf | IKEA | IKEA | 49.99 | Budget | 16 | [page](https://www.ikea.com/de/de/p/billy-buecherregal-weiss-00263850/) | [PDF](https://www.ikea.com/de/de/assembly_instructions/billy-buecherregal-weiss__AA-1823127-9-2.pdf) |
| IK-02 | A | KALLAX Shelving unit, white, 77x147 cm | Shelf | IKEA | IKEA | 49.99 | Budget | 36 | [page](https://www.ikea.com/de/de/p/kallax-regal-weiss-80275887/) | [PDF](https://www.ikea.com/de/de/assembly_instructions/kallax-regal-weiss__AA-2703433-1-2.pdf) |
| IK-03 | A | PAX Wardrobe frame, white, 100x58x201 cm | Wardrobe | IKEA | IKEA | 80.00 | Budget | 24 | [page](https://www.ikea.com/de/de/p/pax-korpus-kleiderschrank-weiss-70458203/) | [PDF](https://www.ikea.com/de/de/assembly_instructions/pax-korpus-kleiderschrank-weiss__AA-2174072-9-2.pdf) |
| IK-04 | A | MICKE Desk, white, 73x50 cm | Desk | IKEA | IKEA | 59.99 | Budget | 24 | [page](https://www.ikea.com/de/de/p/micke-schreibtisch-weiss-30213076/) | [PDF](https://www.ikea.com/de/de/assembly_instructions/micke-schreibtisch-weiss__AA-476626-10-2.pdf) |
| IK-05 | A | MALM Bed frame, high, white, 140x200 cm | Bed (frame) | IKEA | IKEA | 129.00 | Mid | 20 | [page](https://www.ikea.com/de/de/p/malm-bettgestell-hoch-weiss-s29931596/) | [PDF](https://www.ikea.com/de/de/assembly_instructions/malm-bettgestell-hoch-weiss__AA-2558683-1-2.pdf) |
| IK-06 | A | HEMNES Sideboard, white stain/light brown, 157x88 cm | Cabinet | IKEA | IKEA | 299.00 | Mid | 40 | [page](https://www.ikea.com/de/de/p/hemnes-sideboard-weiss-gebeizt-hellbraun-70476259/) | [PDF](https://www.ikea.com/de/de/assembly_instructions/hemnes-sideboard-weiss-gebeizt-hellbraun__AA-1422820-10-2.pdf) |
| IK-07 | B | STORKLINTA Chest of 6 drawers, white, 70x50x120 cm | Chest of drawers | IKEA | IKEA | 159.00 | Mid | 40 | [page](https://www.ikea.com/de/de/p/storklinta-kommode-mit-6-schubladen-weiss-70627545/) | [PDF](https://www.ikea.com/de/de/assembly_instructions/storklinta-kommode-mit-6-schubladen-weiss__AA-2620328-4-2.pdf) |
| IK-08 | B | HEMNES Day-bed frame with 3 drawers, white, 80x200 cm | Bed (day-bed) | IKEA | IKEA | 259.00 | Mid | 36 | [page](https://www.ikea.com/de/de/p/hemnes-tagesbettgestell-3-schubladen-weiss-90349326/) | [PDF](https://www.ikea.com/de/de/assembly_instructions/hemnes-tagesbettgestell-3-schubladen-weiss__AA-1913852-7-2.pdf) |
| IK-09 | B | PAX Pair of sliding door frames with rail, white, 200x236 cm | Wardrobe doors | IKEA | IKEA | 190.00 | Mid | 36 | [page](https://www.ikea.com/de/de/p/pax-rahmen-f-schiebetuerpaar-mit-schiene-weiss-80458194/) | [PDF](https://www.ikea.com/de/de/assembly_instructions/pax-rahmen-f-schiebetuerpaar-mit-schiene-weiss__AA-2213695-9-2.pdf) |
| IK-10 | C | IVAR Cabinet, pine, 80x30x83 cm | Cabinet | IKEA | IKEA | 69.00 | Budget | 20 | [page](https://www.ikea.com/de/de/p/ivar-schrank-kiefer-40033763/) | [PDF](https://www.ikea.com/de/de/assembly_instructions/ivar-schrank-kiefer__AA-2272100-5-2.pdf) |
| IK-11 | C | NORDLI Chest of 8 drawers, white, 120x99 cm (modular) | Chest of drawers | IKEA | IKEA | 369.00 | Upper | 72 (3 manuals: 36 + 16 + 20) | [page](https://www.ikea.com/de/de/p/nordli-kommode-mit-8-schubladen-weiss-s79239503/) | [PDF](https://www.ikea.com/de/de/assembly_instructions/nordli-deckplatte-und-sockel-weiss__AA-2024714-5-2.pdf) |
| IK-12 | C | SMÅSTAD Loft bed frame/desk/storage, white, 90x200 cm | Bed (loft) + desk | IKEA | IKEA | 419.00 | Upper | 140 (3 manuals: 60 + 44 + 36) | [page](https://www.ikea.com/de/de/p/smastad-hochbettgest-arbeitspl-aufbew-weiss-50454036/) | [PDF](https://www.ikea.com/de/de/assembly_instructions/smastad-hochbettgest-arbeitspl-aufbew-weiss__AA-2200882-8-2.pdf) |
| RT-01 | A | OTTO home AGORDO wardrobe, decor/high-gloss front (widths 91–405 cm) | Wardrobe | Otto | Retailer | 199.99 | Mid | 18 | [page](https://www.otto.de/p/otto-home-kleiderschrank-schrank-schlafzimmer-garderobe-stauraum-agordo-front-dekor-hochglanz-in-zwei-griff-farben-breiten-91-405-cm-durchdachte-innenausstattung-in-8-breiten-und-2-hoehen-made-in-germany-1844839692/) | [PDF](https://d.otto.de/files/a916fc05-17d6-5f05-b642-46e9d1cc8c9e.pdf) |
| RT-02 | A | Based Drehtuerenschrank Joe, white, 3 doors | Wardrobe | Mömax | Retailer | 66.00 | Budget | 19 (13 + 6) | [page](https://www.moemax.de/p/based-drehtuerenschrank-joe-wei-002522044502) | [PDF](https://moemax.a.bigcontent.io/v1/static/PIElkDD3GHzGH-3rTlJBGExg/ma-joe-58-313.pdf) |
| RT-03 | B | FORTE Kleiderschrank Kalixtus, 200x190x60 cm, 2 sliding + 2 hinged doors | Wardrobe | Otto | Retailer | 299.99 | Mid | 61 | [page](https://www.otto.de/p/forte-kleiderschrank-kalixtus-made-in-europe-b-h-t-ca-200x190x60-cm-2-schiebetueren-2-drehtueren-8-einlegeboeden-kombination-aus-dreh-und-schwebetueren-mehrere-farben-C1603818446/?variationId=1854471004) | [PDF](https://d.otto.de/files/b5028a20-c50b-5af3-8555-982a1587d01d.pdf) |
| RT-04 | B | OTTO home Sideboard PARIS, 110 cm, handle-less | Cabinet / chest | Otto | Retailer | 169.99 | Mid | 17 | [page](https://www.otto.de/p/otto-home-sideboard-paris-1-st-moderne-110cm-breite-grifflose-kommode-vielseitig-einsetzbar-1061280804/?variationId=1061280813) | [PDF](https://d.otto.de/files/6dbb94f1-2c4e-5ed4-bd11-89bd62fba9d1.pdf) |
| RT-05 | C | Wimex Schwebetürenschrank Bramfeld, with glass elements | Wardrobe | Otto | Retailer | 259.99 | Mid | 28 | [page](https://www.otto.de/p/wimex-schwebetuerenschrank-bramfeld-kleiderschrank-mit-glaselementen-und-zusaetzlichen-einlegeboeden-757095569/?variationId=1003402128) | [PDF](https://d.otto.de/files/0ddeffea-b0d9-5b38-870f-031cc1d12bce.pdf) |
| RT-06 | B | Wimex Kleiderschrank Taiga, with mirror and drawers at comfortable height | Wardrobe | Otto | Retailer | 449.99 | Upper | 26 (2 manuals: 12 + 14) | [page](https://www.otto.de/p/wimex-kleiderschrank-taiga-kleiderschrank-mit-spiegel-mit-schubladen-auf-bequemer-hoehe-garderobe-schlafzimmerschrank-C588495249/) | [PDF](https://d.otto.de/files/951480a3-e9da-5c25-99ef-9d1af1265a86.pdf) |
| RT-07 | C | Stralsunder Wandboard, Risseiche, 180 cm (Vilm series; manual covers the whole combination) | Wall unit (modular) | Roller | Retailer | 165.99 | Mid | 6 | [page](https://www.roller.de/wandregale-und-boards/wandboard-risseiche-180-cm/1228005300/) | [PDF](https://www.roller.de/medias/sys_master/root/h74/h06/12319350685726/1228005300-2247.pdf) |
| RT-08 | A | skølm "Atria" wardrobe, metal, 170x45x80 cm (bela living) | Wardrobe | Check24 Möbel | Retailer | 198.99 | Mid | 34 | [page](https://moebel.check24.de/product/51C2DB8EAAEAE1) | [PDF](https://cdn.moebel.check24.de/docs/51c/51c2db8eaaeae1-029d1db95f92a2705a6d539db24ad2e284a03232.pdf) |
| RT-09 | C | heute-wohnen shoe cabinet with seat HWC-A27 (manual model #60159) | Cabinet / chest | Check24 Möbel | Retailer | 167.20 | Mid | 11 | [page](https://moebel.check24.de/product/6B5AB4838004E7) | [PDF](https://cdn.moebel.check24.de/docs/6b5/6b5ab4838004e7-3ee3a59104ca427c4e7d18f1086bee381cf6044d.pdf) |
| RT-10 | A | Bellamio day bed “Ayr” 90x200 cm, pine, with pull-out guest bed | Bed (day-bed) | Check24 Möbel | Retailer | 179.99 | Mid | 33 | [page](https://moebel.check24.de/product/4F94EA7842DE6F) | [PDF](https://cdn.moebel.check24.de/docs/288/288824751cf5a1-efd5c8425c6e1d594a756e54f7ca51e84c367780.pdf) |
| RT-11 | A | BoConcept Como Regal (model 4050), 154x26x26 cm | Shelf | BoConcept | Retailer | 381.65 | Upper | 3 | [page](https://www.boconcept.com/de-de/p/como/3404050-4:0702/) | [PDF](https://assets.boconcept.com/5f586710-eec6-4edb-90a2-af2c0074be76/943404050_v5_05_Original%20file.pdf) |
| RT-12 | B | BoConcept Lugano Wandschrank (model 1500), wall-hung | Cabinet (wall-hung) | BoConcept | Retailer | 534.65 | Upper | 7 | [page](https://www.boconcept.com/de-de/p/lugano/3801500-4:0702/) | [PDF](https://assets.boconcept.com/4cbebc38-a161-4a85-9057-af330076b759/943801500_v4_10_Original%20file.pdf) |
| RT-13 | A | Carryhome Kommode, 80/103/48 cm, 4 drawers | Chest of drawers | XXXLutz | Retailer | 121.68 | Mid | 12 | [page](https://www.xxxlutz.de/p/carryhome-kommode-80-103-48-cm-4-schublade_n-000003003402) | [PDF](https://xxxlutz.a.bigcontent.io/v1/static/PIECsYYK-VyT76nTWXrnhZFg/02.pdf) |
| RT-14 | A | Carryhome Kommode Bobby, 120/84/35 cm, 2 drawers | Chest / cabinet | XXXLutz | Retailer | 59.90 | Budget | 3 | [page](https://www.xxxlutz.de/p/carryhome-kommode-bobby-120-84-35-cm-2-schublade_n-000887024122) | [PDF](https://xxxlutz.a.bigcontent.io/v1/static/PIZWMcNwNnebbzJUZA0CsojA/aufbauanleitung-08870241-22.pdf) |
| RT-15 | A | hom'in Schreibtisch, 102/40/76 cm, white, with storage | Desk | XXXLutz | Retailer | 69.90 | Budget | 7 | [page](https://www.xxxlutz.de/p/hom-in-schreibtisch-102-40-76-cm-weiss-stauraum-002798015401) | [PDF](https://xxxlutz.a.bigcontent.io/v1/static/PIdJYmGZLS_37em_e_UHzo5A/aufbauanleitung-27980154-01.pdf) |
| RT-16 | B | Mid.you Drehtuerenschrank, 270/225/52 cm, cashmere, 6 doors | Wardrobe | XXXLutz | Retailer | 359.00 | Upper | 23 | [page](https://www.xxxlutz.de/p/mid-you-drehtuerenschrank-270-225-52-cm-in-kaschmir-6-tuer_en-002522027824) | [PDF](https://xxxlutz.a.bigcontent.io/v1/static/PIlx7M9J0cQVbiS1v03bfGog/montageanleitung-25220278-24.pdf) |
| RT-17 | B | Mid.you Regal, oak-coloured | Shelf | XXXLutz | Retailer | 134.10 | Mid | 4 | [page](https://www.xxxlutz.de/p/mid-you-regal-eichefarben-000657007808) | [PDF](https://xxxlutz.a.bigcontent.io/v1/static/PIZgLHrJ6CceSEj4wmmaYilA/06570078-05-08.pdf) |
| RT-18 | C | Decortie Bücherregal Molly Nr. 4, anthracite, 94/30/179 cm | Shelf | XXXLutz (marketplace) | Retailer | 246.99 | Mid | 32 | [page](https://www.xxxlutz.de/p/decortie-buecherregal-molly-nr-4-anthrazit-94-30-179-cm-800001561925) | [PDF](https://xxxlutz.a.bigcontent.io/v1/static/NCfqPQATW_7aDgsWx0S5rAlQ/800001561925-assembly_document-1778147176011.pdf) |
| RT-19 | A | JYSK Kleiderschrank FANDRUP, 145x176 cm, 3 doors, 3 drawers, white | Wardrobe | JYSK | Retailer | 150.00 | Mid | 37 | [page](https://jysk.de/aufbewahrung/kleiderschranke/kleiderschrank-fandrup-145x176-3-tueren-3-schubladen-weiss) | [PDF](https://cdn1.jysk.com/ttr/ai/7077486.pdf) |
| RT-20 | A | JYSK Regal ASTRUP, 6 shelves, black | Shelf | JYSK | Retailer | 30.00 | Budget | 15 | [page](https://jysk.de/aufbewahrung/bucherregale-und-raumteiler/regal-astrup-6-regale-schwarz) | [PDF](https://cdn4.jysk.com/ttr/ai/5246669.pdf) |
| RT-21 | B | JYSK Schreibtisch LIMFJORDEN, 60x120 cm, 4 drawers, white | Desk | JYSK | Retailer | 125.00 | Mid | 32 | [page](https://jysk.de/buro/schreibtische/schreibtisch-limfjorden-60x120-4-schubladen-weiss) | [PDF](https://cdn1.jysk.com/ttr/ai/6761249.pdf) |
| RT-22 | A | POCO Megakommode Nevada, Sonoma oak look, 155x84x35 cm | Chest of drawers | POCO | Retailer | 111.00 | Mid | 13 | [page](https://www.poco.de/p/megakommode-nevada-eiche-sonoma-nachbildung-b-h-t-ca-155x84x35-cm-510605800) | [PDF](https://static.poco.de/static/media/94/d5/13/1792612938/4620175-.pdf) |
| RT-23 | A | POCO Kleiderschrank Duisburg, graphite, 135x199x58 cm | Wardrobe | POCO | Retailer | 228.00 | Mid | 27 | [page](https://www.poco.de/p/kleiderschrank-duisburg-graphit-b-h-t-ca-135x199x58-cm-508441200) | [PDF](https://static.poco.de/static/media/51/78/5a/1792602637/4600534-.pdf) |
| RT-24 | A | Mömax Regal Multistauraum, white | Shelf | Mömax | Retailer | 33.68 | Budget | 11 | [page](https://www.moemax.de/p/moemax-regal-multistauraum-wei-002427019419) | [PDF](https://moemax.a.bigcontent.io/v1/static/PITiQ0FATh9gvukqgP7neONQ/aufbauanleitung-af-19.pdf) |
| RT-25 | A | Based Kommode, Sonoma oak | Chest of drawers | Mömax | Retailer | 25.00 | Budget | 8 | [page](https://www.moemax.de/p/based-kommode-in-sonoma-eiche-001803036101) | [PDF](https://moemax.a.bigcontent.io/v1/static/PIhKVqXptFDJ00v1fsOvLc5w/kommode-andrea.pdf) |
| RT-26 | B | Based Schwebetürenschrank Time, white | Wardrobe | Mömax | Retailer | 149.00 | Mid | 16 | [page](https://www.moemax.de/p/based-schwebetuerenschrank-time-wei-002427026801) | [PDF](https://moemax.a.bigcontent.io/v1/static/PIaBlwL5NttMLDkLSTNX0IMQ/aufbauanleitung.pdf) |
| RT-27 | B | Mömax Kommode Multistauraum, white, 120x80x40 cm | Chest / cabinet | Mömax | Retailer | 81.75 | Budget | 19 | [page](https://www.moemax.de/p/moemax-kommode-multistauraum-wei-002427019428) | [PDF](https://moemax.a.bigcontent.io/v1/static/PIHPbqcfnQIDZ_EKPaoJTl7w/aufbauanleitung-af-28.pdf) |
| RT-28 | C | Bessagi Home Polsterbett Serena, ivory, 180x200 cm, with storage | Bed (upholstered, storage) | Mömax | Retailer | 542.25 | Upper | 11 | [page](https://www.moemax.de/p/bessagi-home-polsterbett-serena-elfenbein-ca-180x200-cm-stauraum-002216003201) | [PDF](https://moemax.a.bigcontent.io/v1/static/PIQZYgX0jcvCzEcktqF96fEw/22160032-01-02-03-ai.pdf) |
| MF-01 | A | FMD Mehrzweckschrank Inca 1, width 50 cm, adjustable shelves | Cabinet | Otto (manufacturer brand) | Manufacturer | 73.99 | Budget | 12 | [page](https://www.otto.de/p/fmd-mehrzweckschrank-inca-1-flurschr-aktenschr-verstellb-boeden-mit-ohne-spiegel-b-50-cm-645000041/) | [PDF](https://d.otto.de/files/b53e8e7f-9658-5b0a-ae5c-a702ada645f3.pdf) |
| MF-02 | A | Rauch Schubkastenkommode Flipp, 160/180 cm, 2 doors, 5 drawers, soft close | Chest / cabinet | Otto (manufacturer brand) | Manufacturer | 299.99 | Mid | 32 | [page](https://www.otto.de/p/rauch-schubkastenkommode-flipp-schubladenkommode-waescheschrank-schrank-breite-160-180-cm-mit-4-einlegeboeden-2-tuerig-mit-5-schubladen-und-soft-close-funktion-in-zwei-breiten-1800253555/) | [PDF](https://d.otto.de/files/bd9e67cf-1e9a-521e-89b7-606534d780cf.pdf) |
| MF-03 | A | Wiemann Bett Kiruna, oak look, upholstered headboard, 4 height settings | Bed (frame) | Otto (manufacturer brand) | Manufacturer | 519.99 | Upper | 9 | [page](https://www.otto.de/p/wiemann-bett-kiruna-bettgestell-bettrahmen-eiche-nachbildung-polsterkopfteil-4-fache-liegehoehenverstellung-made-in-germany-polsterkopfteil-aus-kunstleder-verschiedene-groessen-in-komforthoehe-1143754787/) | [PDF](https://d.otto.de/files/d82454db-506f-5629-9a99-3b6f387ba092.pdf) |
| MF-04 | A | Ehrenkind Kleiderschrank Linia, pine, 100 cm | Wardrobe | Ehrenkind (direct) | Manufacturer | 809.90 | Upper | ~19–20 | [page](https://www.ehrenkind.de/products/kleiderschrank-linia-100-cm-kiefer-natur) | [PDF](https://www.ehrenkind.de/cdn/shop/files/69ca539f_Montageanleitung_Kleiderschrank-Linia-Kiefer-100cm.pdf) |
| MF-05 | A | Germania Schuhschrank Ameca, with drawer, depth 22 cm, soft close | Cabinet (shoe) | Otto (manufacturer brand) | Manufacturer | 174.99 | Mid | 24 | [page](https://www.otto.de/p/germania-schuhschrank-ameca-1-st-mit-schubl-fuer-schmale-flure-tiefe-22cm-soft-close-verstellb-boeden-C1730655572/) | [PDF](https://d.otto.de/files/d3ca7a30-953f-5eb9-8c6c-0829a33185e0.pdf) |
| MF-06 | B | FMD Eckschreibtisch Augsburg, desk + sideboard, 117 or 148 cm | Desk (corner) | Otto (manufacturer brand) | Manufacturer | 84.49 | Budget | 28 | [page](https://www.otto.de/p/fmd-eckschreibtisch-augsburg-schreibtisch-sideboard-m-stauraum-beids-montierb-117-oder-148-cm-C437282721/) | [PDF](https://d.otto.de/files/f3814ccf-3616-599d-8276-7e257db4254c.pdf) |
| MF-07 | B | FMD Schuhschrank Step 5, 5 tilt flaps, depth 17 cm | Cabinet (shoe) | Otto (manufacturer brand) | Manufacturer | 75.99 | Budget | 16 | [page](https://www.otto.de/p/fmd-schuhschrank-step-5-schuhkipper-5-schuhklappen-fuer-schmale-flure-tiefe-17-cm-323143735/) | [PDF](https://d.otto.de/files/4ebcb400-431f-5e3b-a0f9-153ab4980294.pdf) |
| MF-08 | B | Borchardt Möbel Sideboard Vaasa, 190 cm, 3 doors, 4 drawers, push-to-open | Sideboard | Otto (manufacturer brand) | Manufacturer | 239.99 | Mid | 11 | [page](https://www.baur.de/p/AKLBB478245689) | [PDF](https://bilder.baur.de/v1/static/7a1054bae4411c2fa08bc18b02f6f21e.pdf) |
| MF-09 | C | Schildmeyer Spiegelschrank Dorina, 70 cm, with lighting | Cabinet (bathroom mirror) | Baur (manufacturer brand) | Manufacturer | 166.99 | Mid | 15 | [page](https://www.baur.de/p/AKLBB425601645) | [PDF](https://bilder.baur.de/v1/static/5c62049887076cea1c425be93d64a667) |
| MF-10 | C | PAIDI Etagenbett TIAGO with ladder, 160/180 cm | Bed (bunk) | Baur (manufacturer brand) | Manufacturer | 720.21 | Upper | 17 | [page](https://www.baur.de/p/AKLBB2034215194) | [PDF](https://bilder.baur.de/v1/static/a02e0f5bfd7f5f95f15eb52af698d28c.pdf) |

Notes on single rows:
- **RT-08 / RT-09:** listed on Check24 under new names; matched via the Check24 product ID in the PDF file name (strong evidence, not 100% proof).
- **RT-10 (Bellamio Ayr):** page exists but "currently not available" on Check24 and Amazon (22 Nov).
- **RT-12 (Lugano):** difficulty evidence is only BoConcept's own rating ("Höherer Montageaufwand"); BoConcept shows no customer reviews.
- **MF-10 (PAIDI TIAGO):** only 1 review, but it criticises the manual directly.
- **All Otto rows:** could not be re-checked automatically (Otto blocks bots); a human should click through them once.

### 11.1 Reserve (backups)

| ID | Basket | Product | Bought at | Group |
|---|---|---|---|---|
| RS-01 | B | Flieks Hochbett 90x200 cm with desk and wardrobe | Otto (marketplace) | Retailer |
| RS-02 | A | Carryhome Kommode, 155/83/42 cm, 6 drawers | XXXLutz | Retailer |
| RS-03 | A | Mid.you Kommode Korsika, 120/87/40 cm, 3 drawers | XXXLutz | Retailer |
| RS-04 | C | Carryhome Schwebetürenschrank, 270/210/65 cm, 3 doors | XXXLutz | Retailer |
| RS-05 | A | JYSK Kleiderschrank TRANUM, 180x214 cm, 5 doors, 3 drawers | JYSK | Retailer |
| RS-06 | A | JYSK Kommode VITTRUP, 3+3 drawers | JYSK | Retailer |
| RS-07 | C | Mömax Regal Queens, natural/black | Mömax | Retailer |
| RS-08 | A | Wiemann Bett Shanghai, upholstered headboard | Otto (manufacturer brand) | Manufacturer |
| RS-09 | B | Borchardt Möbel Kommode Vaasa, 152 cm, push-to-open | Otto (manufacturer brand) | Manufacturer |
| RS-10 | C | Rauch Kleiderschrank Elvik (Rauch ONE quick-assembly system) | Otto (manufacturer brand) | Manufacturer |

Candidates that were checked and **rejected** (do not re-check unless something changed): Höffner BEN / Brescia (no PDF), Germania Schuhbank 3972 (no listing), Mäusbacher Lilly wardrobe (set only), Flex-Well Apothekerschrank Wito at Hornbach (54 reviews, 2.7/5, interesting one-page poster manual, but German origin of Flex-Well not verifiable), Schildmeyer Hochschrank Edda at Lidl (no reviews), PAIDI items with 0 reviews, Wimex Easy (no PDF).

---

## Appendix A – How the set was built: iterations and lessons learned

**How quality improved (status counts):**

| Checkpoint | Rows | Official PDF | Aggregator | Not found |
|---|---|---|---|---|
| After first batches | 24 | 12 | 4 | 8 |
| All 50 entered | 50 | 41 | 3 | 6 |
| After browser pass and swaps | 50 | 48 | 0 | 2 |
| Final (22 Nov 2026) | 50 | **50** | 0 | 0 |

**Fixes that mattered**

| Before | After | Why |
|---|---|---|
| MALM chest of 6 drawers | STORKLINTA chest of 6 drawers | MALM chests no longer on IKEA.de; STORKLINTA has an IKEA.de review citing a partly wrong manual |
| Schlafkontor wardrobe Joe (Otto) | Based wardrobe Joe (Mömax) | Otto blocked automated access, PDF unreachable |
| Wimex Easy (Baur) | Mömax chest Multistauraum | No PDF, only 2 reviews; retailer admits unnumbered parts |
| Flieks loft bed | Wimex wardrobe Taiga (Flieks → reserve) | 5 reviews vs. 1,516 and a direct manual complaint |
| IVAR shelf combination | IVAR cabinet | Combination has no own manual |
| PAX sliding doors 150 cm | 200 cm | Variant actually sold on IKEA.de |
| IKEA PDFs from CH/AU/US sites | ikea.com/de PDFs | German market rule |
| Höffner BEN + Brescia | BoConcept Como + Lugano | Höffner offers no PDFs; Brescia page 404 |
| Germania Schuhbank 3972 + Mäusbacher Lilly | Schildmeyer mirror cabinet Dorina + PAIDI bunk bed TIAGO | Not sold any more / only as a set; new brands with official PDFs |
| Bramfeld "36 sheets" (from a review) | 28 PDF pages | Count from the PDF, not from reviews |

**Rules of thumb**

1. Product pages beat search engines: most retailer PDFs and review counts are not indexed.
2. Re-check availability at the end – 7 of 50 items were delisted, renamed or became unavailable within one week.
3. Count pages from the PDF; never copy page counts from reviews or previews.
4. Shop reviews > forums for difficulty evidence.
5. Keep a reserve list; swaps then take minutes.
6. Do not overwrite the user's newer file: always ask for their latest version before editing, and change only what was asked (diff the workbook cell by cell after editing).
7. Formulas only in summary sheets; recalculate and check for 0 errors before delivery.
