// Builds every logo file in assets/brand/ from the logo the website uses (the allen-key mark and "Buildit" in Archivo 650).
// The lettering is turned into vector shapes, so the SVGs look the same everywhere, with or without the font installed.
//
// Run from the project folder:  node assets/brand/make.mjs
// Needs: npm install (playwright-core and the self-hosted fonts), a Chromium for Playwright (as for npm run xcheck),
// and Python 3 with fontTools (pip install fonttools). The fonts' Brotli step uses Node's own zlib, nothing else to install.
import { chromium } from 'playwright-core';
import { findBrowser } from '../../server/render.js';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..', '..');
const FONT = path.join(root, 'node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2');
const INK = '#171512', LIGHT = '#F3E7D3', YELLOW = '#FFC400', KRAFT = '#E2C9A7', LABEL = '#FFFDF9';
const NAME = 'Buildit';
// the mark, as on the website (viewBox 0 0 48 48); its strokes and disc reach x 4.7–44.3, y 13–44.3
const MARK = stroke => `<circle cx="20" cy="28" r="15" fill="${YELLOW}"/><path d="M7 42L29 20a3 3 0 0 1 4.2 0L42 28.8" fill="none" stroke="${stroke}" stroke-width="6.5" stroke-linejoin="round"/>`;
const MARK_BOX = { x: 4.7, y: 13, w: 39.6, h: 31.3 };
const tmp = path.join(os.tmpdir(), 'buildit-brand'); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
for (const d of ['svg', 'png', 'youtube', 'social']) mkdirSync(path.join(here, d), { recursive: true });

const browser = await chromium.launch({ executablePath: findBrowser() || undefined });
const page = await browser.newPage();

// 1. the header logo at 40× its size in Chrome: where the mark sits, where each letter starts, and the baseline
// (site: mark 34 px, gap 10 px, name Archivo 650 25 px, letter-spacing -0.035em, line-height 1, centred)
const S = 40;
writeFileSync(path.join(tmp, 'measure.html'), `<!doctype html><style>
  @font-face{font-family:Archivo;src:url("file://${FONT}") format("woff2");font-weight:100 900;font-stretch:62% 125%}
  body{margin:0} .brand{display:inline-flex;align-items:center;gap:${10 * S}px}
  svg{width:${34 * S}px;height:${34 * S}px;flex:none} .name{font:650 ${25 * S}px/1 Archivo;letter-spacing:-.035em;font-stretch:100%;white-space:nowrap}
  #base{display:inline-block;width:0;height:0;vertical-align:baseline}
</style><div class="brand"><svg viewBox="0 0 48 48">${MARK(INK)}</svg><span class="name"><span id="t">${NAME}</span><i id="base"></i></span></div>`);
await page.goto(`file://${path.join(tmp, 'measure.html')}`);
await page.evaluate(() => document.fonts.ready);
const m = await page.evaluate(() => {
  const svg = document.querySelector('svg').getBoundingClientRect(), t = document.getElementById('t').firstChild, xs = [];
  for (let i = 0; i < t.length; i++) { const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 1); xs.push(r.getBoundingClientRect().left); }
  return { svg: { x: svg.left, y: svg.top, w: svg.width }, xs, base: document.getElementById('base').getBoundingClientRect().top, font: parseFloat(getComputedStyle(document.querySelector('.name')).fontSize) };
});

// 2. the letters as outlines, with Python's fontTools (Archivo at weight 650, normal width), placed where Chrome put them
writeFileSync(path.join(tmp, 'brotli.py'), `import subprocess
def decompress(data):
    return subprocess.run(['node', '-e', 'process.stdout.write(require("zlib").brotliDecompressSync(require("fs").readFileSync(0)))'], input=data, capture_output=True, check=True).stdout
`);
writeFileSync(path.join(tmp, 'outline.py'), `import sys, json
sys.path.insert(0, ${JSON.stringify(tmp)})
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
m = json.loads(sys.argv[2])
font = instancer.instantiateVariableFont(TTFont(sys.argv[1]), {"wght": 650, "wdth": 100})
gs, cmap, upm = font.getGlyphSet(), font.getBestCmap(), font["head"].unitsPerEm
s = m["font"] / upm
out, box = [], [1e9, 1e9, -1e9, -1e9]
for ch, x in zip(m["name"], m["xs"]):
    g = gs[cmap[ord(ch)]]
    t = (s, 0, 0, -s, x, m["base"])
    p = SVGPathPen(gs, ntos=lambda v: ("%.2f" % v).rstrip("0").rstrip("."))
    g.draw(TransformPen(p, t)); out.append(p.getCommands())
    b = BoundsPen(gs); g.draw(TransformPen(b, t))
    if b.bounds: box = [min(box[0], b.bounds[0]), min(box[1], b.bounds[1]), max(box[2], b.bounds[2]), max(box[3], b.bounds[3])]
print(json.dumps({"paths": out, "box": box}))
`);
const letters = JSON.parse(execFileSync('python3', [path.join(tmp, 'outline.py'), FONT, JSON.stringify({ ...m, name: NAME })], { encoding: 'utf8' }));

// 3. the SVG files: the logo (mark + name) and the mark alone, each for light and for dark backgrounds
const k = m.svg.w / 48; // mark units → px
const markIn = { x0: m.svg.x + MARK_BOX.x * k, y0: m.svg.y + MARK_BOX.y * k, x1: m.svg.x + (MARK_BOX.x + MARK_BOX.w) * k, y1: m.svg.y + (MARK_BOX.y + MARK_BOX.h) * k };
const [lx0, ly0, lx1, ly1] = letters.box;
const vb = { x: Math.min(markIn.x0, lx0), y: Math.min(markIn.y0, ly0) }; vb.w = Math.max(markIn.x1, lx1) - vb.x; vb.h = Math.max(markIn.y1, ly1) - vb.y;
const f = n => Math.round(n * 100) / 100;
const logoSvg = (stroke, text) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(vb.x)} ${f(vb.y)} ${f(vb.w)} ${f(vb.h)}" width="${Math.round(vb.w / S * 4)}" height="${Math.round(vb.h / S * 4)}" role="img" aria-label="Buildit">
  <g transform="translate(${f(m.svg.x)} ${f(m.svg.y)}) scale(${f(k)})">${MARK(stroke)}</g>
  <path fill="${text}" d="${letters.paths.join(' ')}"/>
</svg>
`;
const markSvg = stroke => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK_BOX.x} ${MARK_BOX.y} ${MARK_BOX.w} ${MARK_BOX.h}" width="${Math.round(MARK_BOX.w * 10)}" height="${Math.round(MARK_BOX.h * 10)}" role="img" aria-label="Buildit">${MARK(stroke)}</svg>
`;
const files = {
  'svg/buildit-logo.svg': logoSvg(INK, INK), 'svg/buildit-logo-light.svg': logoSvg(LIGHT, LIGHT),
  'svg/buildit-mark.svg': markSvg(INK), 'svg/buildit-mark-light.svg': markSvg(LIGHT),
};
for (const [p, c] of Object.entries(files)) writeFileSync(path.join(here, p), c);

// 4. PNGs, made by drawing those SVGs (or a small page) in Chrome at the exact size
const dots = (step, size) => `background-color:${KRAFT};background-image:radial-gradient(rgba(90,60,20,.075) ${size}px,transparent ${size * 1.25}px);background-size:${step}px ${step}px`;
const svgFile = n => `file://${path.join(here, 'svg', n)}`;
async function shot(out, w, h, body, transparent = false) {
  writeFileSync(path.join(tmp, 'shot.html'), `<!doctype html><style>
    @font-face{font-family:Archivo;src:url("file://${FONT}") format("woff2");font-weight:100 900;font-stretch:62% 125%}
    html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;${transparent ? 'background:transparent' : ''}} img{display:block}</style>${body}`);
  await page.setViewportSize({ width: w, height: h });
  await page.goto(`file://${path.join(tmp, 'shot.html')}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(here, out), omitBackground: transparent });
}
const ratio = vb.w / vb.h, markRatio = MARK_BOX.w / MARK_BOX.h;
const centre = (w, h, inner) => `<div style="width:${w}px;height:${h}px;display:grid;place-items:center">${inner}</div>`;
// plain logo and mark, transparent, for slides, documents and video editors
await shot('png/buildit-logo-2000.png', 2000, Math.round(2000 / ratio), `<img src="${svgFile('buildit-logo.svg')}" style="width:2000px">`, true);
await shot('png/buildit-logo-light-2000.png', 2000, Math.round(2000 / ratio), `<img src="${svgFile('buildit-logo-light.svg')}" style="width:2000px">`, true);
await shot('png/buildit-mark-1024.png', 1024, 1024, centre(1024, 1024, `<img src="${svgFile('buildit-mark.svg')}" style="width:1024px">`), true);
await shot('png/buildit-mark-512.png', 512, 512, centre(512, 512, `<img src="${svgFile('buildit-mark.svg')}" style="width:512px">`), true);
await shot('png/buildit-mark-light-1024.png', 1024, 1024, centre(1024, 1024, `<img src="${svgFile('buildit-mark-light.svg')}" style="width:1024px">`), true);
// YouTube: channel picture (shown as a circle), banner (only the middle 1546 × 423 shows on every device), video watermark
await shot('youtube/profile-picture-800.png', 800, 800, `<div style="${dots(10, 2)};width:800px;height:800px;display:grid;place-items:center"><img src="${svgFile('buildit-mark.svg')}" style="width:470px"></div>`);
await shot('youtube/banner-2560x1440.png', 2560, 1440, `<div style="${dots(10, 2)};width:2560px;height:1440px;display:grid;place-items:center">
  <div style="display:flex;flex-direction:column;align-items:center;gap:34px"><img src="${svgFile('buildit-logo.svg')}" style="width:760px">
  <p style="margin:0;font:650 64px/1.05 Archivo;font-stretch:92%;letter-spacing:-.03em;color:${INK}">Build it right the first time.</p></div></div>`);
await shot('youtube/watermark-150.png', 150, 150, `<div style="width:150px;height:150px;border-radius:50%;background:${LABEL};display:grid;place-items:center"><img src="${svgFile('buildit-mark.svg')}" style="width:104px"></div>`, true);
// link previews (Open Graph, LinkedIn, X) and a square avatar for other sites
await shot('social/link-preview-1200x630.png', 1200, 630, `<div style="${dots(6, 1.2)};width:1200px;height:630px;display:grid;place-items:center">
  <div style="display:flex;flex-direction:column;align-items:center;gap:26px"><img src="${svgFile('buildit-logo.svg')}" style="width:560px">
  <p style="margin:0;font:650 48px/1.05 Archivo;font-stretch:92%;letter-spacing:-.03em;color:${INK}">Build it right the first time.</p></div></div>`);
await shot('social/avatar-1024.png', 1024, 1024, `<div style="${dots(12, 2.4)};width:1024px;height:1024px;display:grid;place-items:center"><img src="${svgFile('buildit-mark.svg')}" style="width:600px"></div>`);

await browser.close();
rmSync(tmp, { recursive: true, force: true });
console.log('made', [...Object.keys(files), 'png/ (5)', 'youtube/ (3)', 'social/ (2)'].join(', '));
