// The build screen: top bar with Parts · Build · Done, the 3D stage, and the step panel with its fixed next-step button.
import { Viewer } from './viewer/Viewer.js';
import { hardwareReady } from './viewer/parts3d.js';
import { PANEL, firstUse, isBoard, inBox } from './guide.js';
import { checkGuide } from './check.js';
import { toolList, stepTools, toolIcon } from './tools.js';
import { openActual, hasProfile } from './actualSize.js';
import { manualPage, pageNumber, hasManual } from './manual.js';
import { stepNotes, sentences, warnAt, guideLang } from './notes.js';
import { stepSpeech, plainSpeech, clipName } from './speech.js';
import { createReader } from './readaloud.js';
import { api } from './api.js';
import { currentUser } from './account.js';
import { openFinish, finishPicker } from './finish.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const tok = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const colors = () => ({ wood: tok('--wood'), accent: tok('--accent'), edge: tok('--edge') });
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TOUCH = matchMedia('(pointer: coarse)').matches;
const ICON_WARN = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/></svg>';
const ICON_TIP = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z"/></svg>';
const ICON_CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

let viewer = null, guide = null, cur = 0, sub = 0, done = false, thumbs = {}, first = {}, issues = [], ticks = new Set(), tools = [];

function sizeText(p) {
  if (p.kind === PANEL && p.size_mm) { const s = p.size_mm.slice().sort((a, b) => b - a); return `${p.shape ? 'about ' : ''}${s.map(v => Math.round(v)).join(' × ')} mm`; }
  const r = v => Math.round(v * 10) / 10;
  if (p.kind === 'washer' && p.d_mm) return `${r(p.d_mm)} mm across`;
  if (p.d_mm && p.len_mm) return `${r(p.d_mm)} × ${r(p.len_mm)} mm`;
  if (p.len_mm) return `${r(p.len_mm)} mm long`;
  return '';
}
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } } };

let modelsLoaded = false;
export function openGuide(g) {
  // the hardware models load once (a small file); the first guide waits for them, at most a moment
  if (!modelsLoaded) { hardwareReady.then(() => { modelsLoaded = true; openGuide(g); }); return; }
  guide = g; first = firstUse(g); done = false; tools = toolList(g);
  // carry on where you stopped last time
  cur = 0; sub = 0; const s = parseInt(store.get('bw-step-' + g.id), 10); if (s > 0 && s <= g.steps.length) cur = s;
  try { ticks = new Set(JSON.parse(store.get('bi-ticks-' + g.id) || '[]')); } catch { ticks = new Set(); }
  try { issues = checkGuide(g).filter(i => i.level !== 'info'); } catch (e) { issues = []; console.warn('Guide check failed', e); }
  if (!viewer) {
    viewer = new Viewer($('stage'), $('labels'), { colors: colors(), reducedMotion: RM, sizes: $('b-sizes').getAttribute('aria-pressed') === 'true', split: true, paths: true });
    if (import.meta.env.DEV) window.builditViewer = viewer; // for the performance and screenshot tests
    viewer.onPick = part => (part ? showInfo(part) : ($('info').hidden = true));
    viewer.onMove = () => { viewer.ctrl.autoRotate = false; $('z-fit').classList.add('moved'); };
  }
  loadClips(g.id);
  viewer.resize();
  viewer.load(g, openFinish(g, recolour));
  $('stage-card').classList.toggle('dyed', !!viewer.finish);
  thumbs = viewer.thumbnails();
  $('p-name').textContent = g.example ? g.product.replace(/\s*\(example\)\s*$/i, '') : g.product;
  const m = [`${g.steps.length} steps`];
  if (g.time_minutes) m.push(`about ${g.time_minutes} min`);
  if (g.people >= 2) m.push('2 people needed');
  $('p-meta').textContent = m.join(' · ');
  meta = m; summary = null; myRating = null; loadSummary(g.id);
  $('mode-tag').hidden = !g.example;
  const signedIn = !!currentUser();
  $('ask-signin').hidden = signedIn; $('ask-form').hidden = !signedIn;
  renderBench();
  showCoach();
  render();
}

// another colour picked (finish.js): the 3D view at once, the part pictures right after, in place
let recolourTimer = 0;
function recolour(finish) {
  viewer.setFinish(finish);
  $('stage-card').classList.toggle('dyed', !!finish);
  clearTimeout(recolourTimer);
  const g = guide;
  recolourTimer = setTimeout(() => {
    if (guide !== g) return;
    Object.assign(thumbs, viewer.thumbnails(Object.keys(g.parts).filter(id => g.parts[id].kind === PANEL)));
    document.querySelectorAll('#step [data-find] img, #bench [data-find] img').forEach(img => { const t = thumbs[img.closest('[data-find]').dataset.find]; if (t) img.src = t; });
  }, 160);
}

// the camera frames the model in the part of the stage that the legend, tool buttons and tip do not cover
function layoutStage() {
  if (!viewer) return;
  const st = $('stage-card').getBoundingClientRect(); if (!st.height) return;
  const lg = $('hud2'), top = Math.max(16, lg.hidden ? 0 : lg.getBoundingClientRect().bottom - st.top) + 8;
  const lows = [...$('stage-card').querySelectorAll('.tools, #z-fit')]; // the lowest zoom button: on phones they stand in a column at the edge
  if (!$('hint').hidden && $('hint').parentElement === $('stage-card')) lows.push($('hint'));
  const bottom = st.bottom - Math.min(...lows.map(e => e.getBoundingClientRect().top)) + 8;
  viewer.setInsets({ top, bottom });
}
// on phones the tip sits at the top of the step panel instead of over the model
const narrow = matchMedia('(max-width: 959px)');
function placeCoach() {
  const h = $('hint');
  if (narrow.matches) { if (h.parentElement !== $('side-body')) $('side-body').prepend(h); }
  else if (h.parentElement !== $('stage-card')) $('stage-card').insertBefore(h, $('stage-card').querySelector('.tools'));
}
const reframe = () => { placeCoach(); layoutStage(); if (viewer && guide && !viewer.moved) viewer.goCam(true); };
narrow.addEventListener?.('change', reframe);
addEventListener('resize', () => { if (!$('view-build').hidden) reframe(); });

/* ---------- Resizable workspace ---------- */

const divider = $('split-divider');
const workspace = divider.closest('.layout');
const stageCard = $('stage-card');
const sidePanel = $('side');

const landscape = matchMedia(
  '(max-height: 560px) and (max-width: 959px)'
);

const defaultSplitRatios = {
  desktop: 1.6 / 2.6,
  portrait: 0.44,
  landscape: 1.2 / 2.2
};

const splitRatios = { ...defaultSplitRatios };

for (const mode of Object.keys(defaultSplitRatios)) {
  const saved = Number(store.get(`bi-split-${mode}`));

  if (Number.isFinite(saved) && saved > 0 && saved < 1) {
    splitRatios[mode] = saved;
  }
}

let activePointer = null;
let dragOffset = 0;

function getLayoutMode() {
  if (landscape.matches) return 'landscape';
  if (narrow.matches) return 'portrait';
  return 'desktop';
}

function getSplitConfig() {
  const mode = getLayoutMode();
  const vertical = mode === 'portrait';

  const available = vertical
    ? stageCard.offsetHeight + sidePanel.offsetHeight
    : stageCard.offsetWidth + sidePanel.offsetWidth;

  const minViewer = vertical ? 200 : mode === 'landscape' ? 240 : 440;
  const minPanel = vertical ? 180 : mode === 'landscape' ? 240 : 360;

  const min = Math.min(minViewer / available, 0.5);
  const max = Math.max(1 - minPanel / available, 0.5);

  return { mode, vertical, available, min, max };
}

function updateSplitLayout() {
  if ($('view-build').hidden || focusMode) return;
  
  const { mode, vertical, available, min, max } = getSplitConfig();

  if (!available) return;

  const ratio = Math.max(
    min,
    Math.min(max, splitRatios[mode])
  );

  const property = {
    desktop: '--viewer-width',
    portrait: '--viewer-height',
    landscape: '--landscape-width'
  }[mode];

  const factor = vertical ? 56 : 1;

  workspace.style.setProperty(
    property,
    `${(ratio / (1 - ratio)) * factor}fr`
  );

  divider.setAttribute(
    'aria-orientation',
    vertical ? 'horizontal' : 'vertical'
  );

  divider.setAttribute('aria-valuemin', Math.round(min * 100));
  divider.setAttribute('aria-valuemax', Math.round(max * 100));
  divider.setAttribute('aria-valuenow', Math.round(ratio * 100));

  reframe();
}

divider.addEventListener('pointerdown', e => {
  if (e.button !== 0 || activePointer !== null) return;

  const { vertical } = getSplitConfig();
  const rect = divider.getBoundingClientRect();

  activePointer = e.pointerId;

  dragOffset = vertical
    ? e.clientY - rect.top
    : e.clientX - rect.left;

  divider.setPointerCapture(e.pointerId);
  divider.classList.add('dragging');
  divider.focus({ preventScroll: true });

  e.preventDefault();
});

divider.addEventListener('pointermove', e => {
  if (e.pointerId !== activePointer) return;

  const { mode, vertical, available, min, max } = getSplitConfig();

  if (!available) return;

  const rect = stageCard.getBoundingClientRect();

  const position = vertical
    ? e.clientY - rect.top - dragOffset
    : e.clientX - rect.left - dragOffset;

  splitRatios[mode] = Math.max(
    min,
    Math.min(max, position / available)
  );

  updateSplitLayout();
});

divider.addEventListener('lostpointercapture', () => {
  const mode = getLayoutMode();

  store.set(`bi-split-${mode}`, String(splitRatios[mode]));

  activePointer = null;
  divider.classList.remove('dragging');
});

divider.addEventListener('dblclick', () => {
  const mode = getLayoutMode();

  splitRatios[mode] = defaultSplitRatios[mode];
  store.set(`bi-split-${mode}`, String(splitRatios[mode]));

  updateSplitLayout();
});

narrow.addEventListener('change', updateSplitLayout);
landscape.addEventListener('change', updateSplitLayout);

new ResizeObserver(updateSplitLayout).observe(workspace);

/* ---------- Focus mode ---------- */

const focusButton = $('b-focus');
let focusMode = false;

function setFocusMode(enabled) {
  focusMode = enabled;

  workspace.classList.toggle('focus-mode', enabled);

  focusButton.setAttribute('aria-pressed', String(enabled));
  focusButton.title = enabled
    ? 'Exit focus mode (Esc)'
    : 'Enter focus mode';

  focusButton.querySelector('span').textContent = enabled
    ? 'Exit focus'
    : 'Focus mode';

  $('side-body').scrollTop = 0;

  if (enabled) {
    reframe();
  } else {
    updateSplitLayout();
  }
}

focusButton.addEventListener('click', () => {
  setFocusMode(!focusMode);
});

document.addEventListener('keydown', e => {
  if (
    e.key === 'Escape' &&
    focusMode &&
    !$('view-build').hidden &&
    $('pd').hidden &&
    $('ov').hidden &&
    $('speed-menu').hidden &&
    !$('help').matches(':popover-open')
  ) {
    setFocusMode(false);
    focusButton.focus();
  }
});

new ResizeObserver(() => {
  if (focusMode && !$('view-build').hidden) {
    reframe();
  }
}).observe(stageCard);

// "The 3D view may be wrong here": problems the automatic check found in this step (or in the whole guide, at step 0)
function checkBox(step) {
  const list = issues.filter(i => (step === 0 ? i.step == null : i.step === step));
  if (!list.length) return '';
  const head = step === 0 ? 'The automatic check found problems in this guide. Compare each step with the paper manual.'
    : 'The 3D view may be wrong in this step. Follow the paper manual if they differ.';
  const items = list.map(i => `<li>${esc(i.msg)}${i.count > 1 ? ` (${i.count} times)` : ''}</li>`).join('');
  return `<div class="callout check">${ICON_WARN}<div><span>${head}</span><details><summary>What looks wrong</summary><ul>${items}</ul></details></div></div>`;
}

// one part as a row: picture, the manual's letter or number, name and size, count
const partRow = (id, q, tag = 'button') => {
  const p = guide.parts[id] || {}, sz = sizeText(p);
  return `<${tag} class="npart" data-find="${esc(id)}"${tag === 'button' ? ` aria-label="Show ${esc(id)}, ${esc(p.name)} in 3D"` : ''}>${thumbs[id] ? `<img src="${thumbs[id]}" alt="">` : '<span class="noimg"></span>'}<code>${esc(id)}</code><span class="nm"><b>${esc(p.name)}</b>${sz ? `<small>${sz}</small>` : ''}</span><span class="q">${q}×</span></${tag}>`;
};

// one tool as a row: its picture, the part number when it comes in the box, its name and what the manual says about it
const toolRow = e => {
  const tag = e.part ? 'button' : 'div', note = e.part ? 'In the box' : e.note;
  return `<${tag} class="npart tool${e.part ? '' : ' plain'}"${e.part ? ` data-find="${esc(e.part)}" aria-label="Show ${esc(e.part)}, ${esc(e.name)} in 3D"` : ''}>`
    + `<span class="tico">${toolIcon(e.type, 30)}</span>${e.part ? `<code>${esc(e.part)}</code>` : ''}`
    + `<span class="nm"><b>${esc(e.name)}</b>${note ? `<small>${esc(note)}</small>` : ''}</span>${e.part ? `<span class="q">${guide.parts[e.part].qty || 1}×</span>` : ''}</${tag}>`;
};
// the tools one step or sub-step uses, in one line
const toolLine = list => !list.length ? '' : `<div class="tuse" role="group" aria-label="Tools">${list.map(e =>
  `<span class="tchip">${toolIcon(e.type, 18)}${e.part ? `<code>${esc(e.part)}</code>` : ''}<span>${esc(e.name)}</span></span>`).join('')}</div>`;
// parts lists leave out the tools packed in the box: the tools line names them
const packed = id => tools.some(e => e.part === id);

function partsCheck() {
  // only what comes in this box: furniture from another box (a cabinet a drawer kit goes into) is not unpacked
  const ids = boxIds(), boards = ids.filter(id => isBoard(guide.parts[id])), fits = ids.filter(id => !isBoard(guide.parts[id]) && !packed(id));
  const count = list => list.reduce((n, id) => n + (guide.parts[id].qty || 1), 0);
  const tick = (id, name) => `<button class="tick" role="checkbox" data-tick="${esc(id)}" aria-checked="${ticks.has(id)}" aria-label="Found ${esc(name)}"><i>${ICON_CHECK}</i></button>`;
  const row = id => `<div class="prow">${partRow(id, guide.parts[id].qty || 1)}${hasProfile(guide.parts[id].kind, guide.parts[id]) ? `<button class="act" data-act="${esc(id)}">Actual size</button>` : ''}${tick(id, `${id}, ${guide.parts[id].name}`)}</div>`;
  const found = ids.filter(id => ticks.has(id)).length;
  return `<h2 class="step-title">Check the box</h2>
    <p class="instr">${tools.length ? 'Get these tools ready. Then u' : 'U'}npack everything and lay it out. Tick each part as you find it. Tap a part to see it in 3D.</p>
    ${finishPicker('step')}
    ${tools.length ? `<p class="sub-h">Tools <small>${tools.length}</small></p><div class="need">${tools.map(e => `<div class="prow">${toolRow(e)}${tick(e.key, e.name)}</div>`).join('')}</div>` : ''}
    <p class="conf" id="found-n">Found ${found} of ${ids.length}</p>
    ${boards.length ? `<p class="sub-h">Boards <small>${count(boards)}</small></p><div class="need">${boards.map(row).join('')}</div>` : ''}
    ${fits.length ? `<p class="sub-h">Fittings <small>${count(fits)}</small></p><div class="need">${fits.map(row).join('')}</div>` : ''}
    <div class="callout tip">${ICON_TIP}<span>Keep the hardware bags closed until a step asks for them. Small parts roll away.</span></div>
    ${checkBox(0)}`;
}

// one part to take now: its picture, how many, and the manual's number and name to match it with
const partTile = ([id, n]) => {
  const p = guide.parts[id] || {};
  // the size only where it tells two fittings of a kind apart and the name does not say it
  const twin = !isBoard(p) && !/\d/.test(p.name || '') && Object.entries(guide.parts).some(([x, o]) => x !== id && o.kind === p.kind && !isBoard(o));
  const sz = twin ? sizeText(p) : '';
  return `<button class="ptile" data-find="${esc(id)}" aria-label="${n} × ${esc(p.name)}, ${esc(id)}. Show in 3D">${thumbs[id] ? `<img src="${thumbs[id]}" alt="">` : '<span class="noimg"></span>'}`
    + `<span class="pt"><span class="pq"><b>${n}×</b><code>${esc(id)}</code></span><span class="pn">${esc(p.name)}</span>${sz ? `<small>${sz}</small>` : ''}</span></button>`;
};

// What a step or sub-step shows: one action, the parts and the tool for it. A sub-step's own title is the action; a
// step without one uses the manual's title. notes = what the manual's text says and the action line does not (notes.js).
function nowOf(s) {
  const list = viewer.subsOf(cur), u = list[sub] || null, title = u?.title || s.title;
  const need = (u?.title && u.need ? u.need : s.need).filter(([id]) => !packed(id));
  const tools = stepTools(guide, cur, list.length ? list : [{ parts: [], turns: 0 }]);
  // nothing to see in 3D, or a title that is only the manual's own: then the words must carry it all
  const notes = !u?.title || u.unseen ? sentences(s.text) : stepNotes(guide, s, list)[sub] || [];
  return { list, title, need, tools: tools[sub] || tools[0] || [], notes };
}

function stepPanel(s) {
  const pn = hasManual(guide) ? pageNumber(s.page) : null, now = nowOf(s);
  // a step the automatic check flags is never shown as "read clearly"
  const conf = s.confidence === 'high' && issues.some(i => i.step === cur) ? 'medium' : s.confidence;
  const confText = guide.example ? '' : { high: 'Read clearly from the manual', medium: 'Partly guessed. Check the manual', low: 'Unclear in the scan. Check the manual' }[conf] || '';
  const doubt = confText && conf !== 'high';
  // a warning stands where the step starts and at the sub-step it is about; on the others it waits in the fold
  const warning = s.warn ? `<div class="callout warn">${ICON_WARN}<span>${esc(s.warn)}</span></div>` : '';
  const warnNow = sub === 0 || warnAt(guide, s, now.list) === sub;
  return `<h2 class="step-title${now.title.length > 52 ? ' long' : ''}">${esc(now.title)}</h2>
    ${warnNow ? warning : ''}
    ${now.need.length ? `<div class="ptiles">${now.need.map(partTile).join('')}</div>` : ''}
    ${toolLine(now.tools)}
    ${now.notes.length ? `<ul class="notes">${now.notes.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    ${checkBox(cur)}
    <details class="fold" id="full"${fullOpen ? ' open' : ''}><summary><span>Full instruction${pn ? ' and manual page' : ''}</span>${doubt ? `<small class="conf ${conf}"><i></i>${confText}</small>` : ''}</summary>
      <div class="fold-in">
        ${now.title === s.title ? '' : `<h3>${esc(s.title)}</h3>`}
        <p class="instr">${esc(s.text)}</p>
        ${warnNow ? '' : warning}
        ${s.tip ? `<div class="callout tip">${ICON_TIP}<span>${esc(s.tip)}</span></div>` : ''}
        ${confText && !doubt ? `<p class="conf high"><i></i>${confText}${s.page && !pn ? ` · manual page ${esc(s.page)}` : ''}</p>` : doubt && s.page && !pn ? `<p class="conf">Manual page ${esc(s.page)}</p>` : ''}
        ${pn ? `<a class="mpage" id="mpage" target="_blank" rel="noopener"><span class="conf">Loading manual page ${pn}…</span></a>` : ''}
      </div></details>`;
}
// sub-step k of n, beside the read-aloud button: a bar and the count, only the count where many would not fit
function showSubBar(list) {
  const el = $('subbar'), n = list.length;
  el.hidden = n < 2;
  if (n < 2) return;
  el.classList.toggle('many', n > 7);
  el.innerHTML = `${list.map((_, i) => `<i class="${i < sub ? 'd' : i === sub ? 'c' : ''}"></i>`).join('')}<span>${sub + 1} of ${n}</span>`;
}

function donePanel() {
  const N = guide.steps.length, wall = guide.scene?.wall_step;
  const home = currentUser() ? ['#/app', 'Back to my guides'] : ['#/', 'Back to the home page'];
  return `<h2 class="step-title">All ${N} steps done</h2>
    <p class="instr">Before you use it:</p>
    <ul class="done-list"><li>Check that every screw and lock is tight.</li><li>Make sure it stands level and does not wobble.</li>${wall ? `<li>Fix it to the wall, as in step ${wall}, before you put anything on it.</li>` : ''}</ul>
    <p class="muted" style="margin:0">A small fitting left over? Makers often pack a spare. A board or a big part left over means a step was missed: go back through the steps.</p>
    ${ratingBox()}
    <div class="done-acts"><a class="btn" href="${home[0]}">${home[1]}</a></div>`;
}

// "How helpful was this guide?": signed in, the rating is saved with the account, one per guide (saving again
// changes it), and the team sees all ratings together (GET /api/ratings, scripts/ratings.mjs). Signed out: a link to sign in.
let stars = 0, meta = [], summary = null, myRating = null;
const rateText = r => !r ? '' : r.ratings ? `★ ${r.average.toFixed(1)} (${r.ratings})` : 'No ratings yet';
const rateLong = r => r?.ratings ? `Rated ${r.average.toFixed(1)} of 5 by ${r.ratings} ${r.ratings === 1 ? 'person' : 'people'}.` : 'Nobody has rated this guide yet.';
// count and average for everyone, signed in or not, next to the steps and time in the top bar; the person's own
// rating comes with it when they are signed in
function showSummary(r) {
  summary = r;
  $('p-meta').textContent = [...meta, rateText(r)].filter(Boolean).join(' · ');
  $('p-meta').title = r ? rateLong(r) : '';
  if ($('rating-sum')) $('rating-sum').textContent = rateLong(r);
}
async function loadSummary(id) {
  try {
    const j = await (await api(`/api/guides/${encodeURIComponent(id)}/rating`)).json();
    if (guide?.id !== id) return; // another guide by now
    myRating = j.rating ?? null;
    showSummary(j.summary ?? null);
    if (done) fillRating();
  } catch { /* the guide works without its rating */ }
}
function ratingBox() {
  const sum = `<p class="muted" id="rating-sum"></p>`;
  if (!currentUser()) return `<div class="guide-rating"><h3>How helpful was this guide?</h3>${sum}
    <p class="muted"><a href="#/signin">Sign in</a> to rate it. Ratings show us which guides are hard to follow.</p></div>`;
  return `<div class="guide-rating" id="rating">
    <h3 id="rating-h">How helpful was this guide?</h3>${sum}
    <div class="rating-stars" role="group" aria-labelledby="rating-h">${[1, 2, 3, 4, 5].map(n =>
      `<button type="button" data-rate="${n}" aria-label="${n} of 5 stars" aria-pressed="false">☆</button>`).join('')}</div>
    <label for="rating-comment">What could we improve? (optional)</label>
    <textarea id="rating-comment" rows="3" maxlength="500"></textarea>
    <button class="btn primary" id="save-rating" type="button" disabled>Save rating</button>
    <p class="muted" id="rating-status" aria-live="polite"></p>
  </div>`;
}
function showStars(n) {
  stars = n;
  document.querySelectorAll('.rating-stars [data-rate]').forEach(b => {
    const k = Number(b.dataset.rate);
    b.textContent = k <= n ? '★' : '☆';
    b.setAttribute('aria-pressed', String(k === n));
  });
  if ($('save-rating')) $('save-rating').disabled = !n;
}
// the done screen: the count and average, and the person's earlier rating of this guide
function fillRating() {
  if (summary) showSummary(summary);
  if (!$('rating')) return;
  showStars(myRating?.stars || 0);
  if (!myRating) return;
  $('rating-comment').value = myRating.comment || '';
  $('save-rating').textContent = 'Update rating';
  $('rating-status').textContent = 'You rated this guide before. Change it any time.';
}
$('step').addEventListener('click', async e => {
  if (!guide || !done || !$('rating')) return;
  const star = e.target.closest('[data-rate]');
  if (star) return showStars(Number(star.dataset.rate));
  if (e.target.id !== 'save-rating' || !stars) return;
  const btn = $('save-rating'), status = $('rating-status');
  btn.disabled = true; status.textContent = 'Saving…';
  try {
    const j = await (await api(`/api/guides/${encodeURIComponent(guide.id)}/rating`, { method: 'PUT', body: { stars, comment: $('rating-comment').value } })).json();
    myRating = j.rating; showSummary(j.summary ?? summary);
    status.textContent = 'Saved. Thank you!';
    btn.textContent = 'Update rating';
  } catch (err) {
    status.textContent = err.message;
  }
  btn.disabled = !stars;
});

function render() {
  const N = guide.steps.length, s = cur > 0 ? guide.steps[cur - 1] : null;
  // a picture of progress you can also tap; keyboard users use Back/Next and the arrow keys, so the strip is not a tab stop
  $('progress').innerHTML = Array.from({ length: N + 1 }, (_, i) => `<button tabindex="-1" title="${i ? `Step ${i}` : 'Parts check'}" class="${done || i < cur ? 'done' : i === cur ? 'cur' : ''}" data-i="${i}"${!done && i === cur ? ' aria-current="step"' : ''}></button>`).join('');
  const el = $('step');
  el.innerHTML = done ? donePanel() : s ? stepPanel(s) : partsCheck();
  if (done) fillRating();
  if (!RM) { el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap'); }
  $('side-body').scrollTop = 0;
  if (s && !done) showFull(hasManual(guide) ? pageNumber(s.page) : null);

  // tabs
  const tab = done ? 'done' : cur === 0 ? 'parts' : 'build';
  
  // Focus mode is only available during assembly
  focusButton.hidden = tab !== 'build';

  if (tab !== 'build' && focusMode) {
    setFocusMode(false);
  }
  document.querySelectorAll('#tabs [data-tab]').forEach(b => (b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  $('nav-n').textContent = cur > 0 && !done ? `${cur}/${N}` : '';
  // the stage: big step number, "new" legend
  $('hud').className = 'snum' + (done || cur === 0 ? ' word' : '');
  $('hud').innerHTML = done ? 'Finished' : cur === 0 ? 'Lay the parts out like this' : `${cur}<small>/ ${N}</small>`;
  $('hud2').hidden = done || cur === 0;
  const list = cur > 0 && !done ? viewer.subsOf(cur) : [], split = list.length > 1;
  showSubBar(list);
  const nx = split ? list[sub + 1] : null;
  // buttons
  $('prev').disabled = cur === 0 && !done;
  $('next-t').textContent = done ? 'Start again' : cur === 0 ? "Everything's here" : nx ? `Done, next: ${nx.short}` : cur === N ? 'Finish' : 'Done, next step';
  $('sr-step').textContent = done ? 'All steps done' : cur === 0 ? 'Parts check'
    : split ? `Step ${cur} of ${N}, part ${sub + 1} of ${list.length}: ${list[sub].title}` : `Step ${cur} of ${N}: ${list[0]?.title || s.title}`;
  $('info').hidden = true; $('ask-out').hidden = true;
  $('z-fit').classList.remove('moved');

  placeCoach(); layoutStage();
  if (done) { viewer.setFinished(); if (!RM) { viewer.ctrl.autoRotate = true; viewer.ctrl.autoRotateSpeed = 0.8; } }
  else { viewer.setStep(cur, false, sub); viewer.ctrl.autoRotate = false; }
  updatePauseButton();
  $('b-pause').hidden = done || cur === 0 || RM; // with reduced motion there is no animation to pause
  $('speed-control').hidden = done || cur === 0 || RM;
  $('ask').hidden = done;
  $('b-zoom').hidden = done || !viewer.hasDetail(); $('b-zoom').setAttribute('aria-pressed', 'true');
  $('b-sizes').hidden = !viewer.hasSizes();
  markBench(s);
  if (guide.id && !done) { store.set('bw-step-' + guide.id, cur); if (cur > 0) store.set('bw-last-' + guide.id, cur); }
  readStep();
}

// the manual's own text and page: one tap away, and once opened they stay open from step to step
let fullOpen = false;
function showFull(n) {
  const el = $('full'), a = $('mpage');
  const fill = async () => {
    if (!a || a.dataset.filled) return;
    a.dataset.filled = '1';
    const url = await manualPage(guide, n);
    if (!a.isConnected) return; // moved on to another step meanwhile
    const none = () => { a.outerHTML = `<p class="conf">Manual page ${n} is not available</p>`; };
    if (!url) { none(); return; }
    a.innerHTML = `<img alt="Manual page ${n}" src="${esc(url)}">`; a.href = url;
    a.firstChild.onerror = () => a.isConnected && none(); // a page picture that is missing on the server
  };
  el.addEventListener('toggle', () => { fullOpen = el.open; if (el.open) fill(); });
  if (el.open) fill();
}

/* ---------- read aloud ---------- */
const reader = createReader({ store, onChange: showReader });
const LANG_NAME = { en: 'English', de: 'German' };
// what is said now. again = asked for: then the warning and the step's own title come too, on every sub-step
function speechNow(again) {
  const lang = guideLang(guide);
  if (done) return plainSpeech([...$('step').querySelectorAll('.step-title, .instr, .done-list li, .instr + .done-list + .muted')].map(e => e.textContent), guide, 'en');
  const s = cur > 0 ? guide.steps[cur - 1] : null;
  if (!s) return plainSpeech(['Check the box', $('step').querySelector('.instr')?.textContent, tools.length ? `Tools: ${tools.map(e => e.name).join(', ')}` : '', $('step').querySelector('.callout.check span')?.textContent], guide, 'en');
  const now = nowOf(s), start = sub === 0 || again;
  return stepSpeech(guide, { step: start ? { n: cur, title: s.title } : null, action: now.title, parts: now.need, tools: now.tools.map(e => e.name),
    notes: now.notes, warn: start || warnAt(guide, s, now.list) === sub ? s.warn : null, doubt: start && issues.some(i => i.step === cur) }, lang);
}
function readStep(again = false) {
  if (!guide || !reader.state.on || $('view-build').hidden) return reader.stop();
  // a recording of exactly these words; asked for in the middle of a step, the one of the sub-step alone will do
  const id = guide.id, lines = speechNow(again), names = [lines, again ? speechNow(false) : null].filter(Boolean).map(clipName);
  const clip = () => { const said = clips.id === id && names.find(n => clips.names.has(n)); return said ? `/api/guides/${encodeURIComponent(id)}/voice/${said}.mp3` : null; };
  // the first screen opens before the list of recordings is here: wait for it, or the device's voice reads that screen
  reader.say(lines, cur > 0 && !done ? guideLang(guide) : 'en', clips.loading ? clips.loading.then(clip) : clip());
}
// the recordings saved with this guide (server/voice.js); none for most guides
let clips = { id: null, names: new Set(), loading: null };
function loadClips(id) {
  const mine = clips = { id, names: new Set(), loading: null };
  const list = (async () => {
    try { mine.names = new Set((await (await api(`/api/guides/${encodeURIComponent(id)}/voice`)).json()).clips); } catch { /* the device's voice then */ }
  })();
  // a server that never answers must not keep the step silent
  mine.loading = Promise.race([list, new Promise(r => setTimeout(r, 8000))]).then(() => { mine.loading = null; });
}
if (import.meta.env.DEV) window.builditSpeech = () => ({ step: done ? 'done' : `${cur}.${sub + 1}`, lines: speechNow(false), name: clipName(speechNow(false)) }); // for scripts/voice.mjs
function showReader() {
  const { on, speaking, problem } = reader.state, b = $('b-again');
  $('b-read').hidden = !reader.supported;
  $('b-read').setAttribute('aria-pressed', String(on));
  // while it reads aloud, a screen reader does not announce the same step a second time
  $('sr-step').setAttribute('aria-live', on ? 'off' : 'polite');
  b.hidden = !on;
  b.querySelector('span').textContent = speaking ? 'Stop' : 'Say again';
  b.title = speaking ? 'Stop reading (S)' : 'Say it again (S)'; b.setAttribute('aria-label', speaking ? 'Stop reading' : 'Say it again');
  b.querySelector('.i-again').toggleAttribute('hidden', speaking); b.querySelector('.i-stop').toggleAttribute('hidden', !speaking);
  const lang = LANG_NAME[guide ? guideLang(guide) : 'en'], el = $('read-note');
  el.hidden = !problem;
  el.innerHTML = problem === 'none' ? `<span>This device has no ${lang} voice. Add one in its settings, under text to speech, then try again.</span>`
    : problem === 'online' ? `<div><span>This browser only has an online ${lang} voice. It sends the text of each step to the company that makes the voice.</span><div class="row"><button class="btn small" type="button" data-voice="yes">Use online voice</button><button class="btn small" type="button" data-voice="no">Not now</button></div></div>` : '';
}
$('b-read').onclick = () => { reader.turn(!reader.state.on); readStep(true); };
$('b-again').onclick = () => (reader.state.speaking ? reader.stop() : readStep(true));
$('read-note').onclick = e => {
  const v = e.target.closest('[data-voice]')?.dataset.voice; if (!v) return;
  reader.allowOnline(v === 'yes'); readStep(true); $('b-read').focus();
};
$('ask').addEventListener('toggle', () => { if ($('ask').open) reader.stop(); });
$('ask').addEventListener('focusin', e => { if (e.target.id === 'ask-input') reader.stop(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) reader.stop(); });
addEventListener('pagehide', () => reader.stop());
document.addEventListener('click', () => { if (!$('view-build').hidden) reader.tapped(); });
showReader();

// more of the step below the edge of the panel: the text fades out there, so nobody misses a note
const markMore = () => { const b = $('side-body'); $('side').classList.toggle('cut', b.scrollHeight - b.scrollTop - b.clientHeight > 14); };
$('side-body').addEventListener('scroll', markMore, { passive: true });
new ResizeObserver(markMore).observe($('side-body'));
new ResizeObserver(markMore).observe($('step'));

const boxIds = () => Object.keys(guide.parts).filter(id => inBox(guide.parts[id]));

/* ---------- all parts (drawer) ---------- */
function renderBench() {
  $('pd-finish').innerHTML = finishPicker('drawer');
  $('bench').innerHTML = Object.entries(guide.parts).filter(([, p]) => inBox(p)).map(([id, p]) => `
    <div class="pc" data-pc="${esc(id)}">
      <button class="img" data-find="${esc(id)}" aria-label="Find ${esc(p.name)} in 3D">${thumbs[id] ? `<img src="${thumbs[id]}" alt="">` : ''}</button>
      <div class="top"><span class="id">${esc(id)}</span><span class="qty">${p.qty}×</span></div>
      <div class="nm">${esc(p.name)}</div>${sizeText(p) ? `<div class="sz">${sizeText(p)}</div>` : ''}
      ${p.look ? `<div class="lk">${esc(p.look)}</div>` : ''}
      ${hasProfile(p.kind, p) ? `<button class="ibtn act" data-act="${esc(id)}">Actual size</button>` : ''}
    </div>`).join('');
}
// the parts this step takes are outlined, with how many
function markBench(s) {
  const needed = new Map(s && !done ? s.need : []);
  document.querySelectorAll('#bench .pc').forEach(el => {
    const id = el.dataset.pc, n = needed.get(id);
    el.classList.toggle('on', n != null);
    el.querySelector('.badge')?.remove();
    if (n != null) el.insertAdjacentHTML('afterbegin', `<span class="badge">use ${n}</span>`);
  });
}
let drawerOpener = null;
function openDrawer() {
  drawerOpener = document.activeElement;
  $('pd').hidden = false; document.querySelector('.wrap').inert = true; $('pd-x').focus();
}
function closeDrawer(focusBack = true) {
  if ($('pd').hidden) return;
  $('pd').hidden = true; document.querySelector('.wrap').inert = false;
  if (focusBack && drawerOpener?.isConnected) drawerOpener.focus();
}
$('b-parts').onclick = openDrawer;
$('pd-x').onclick = () => closeDrawer();
$('pd').addEventListener('click', e => { if (e.target === $('pd')) closeDrawer(); });

function showInfo(id, note) {
  const p = guide.parts[id]; if (!p) return;
  $('info').innerHTML = `${thumbs[id] ? `<img src="${thumbs[id]}" alt="">` : ''}<div><div class="ttl"><code>${esc(id)}</code>${esc(p.name)}</div>
    ${sizeText(p) ? `<div class="muted" style="font-size:13px">${sizeText(p)}</div>` : ''}
    ${note ? `<div class="muted" style="font-size:13px">${esc(note)}</div>` : ''}
    ${hasProfile(p.kind, p) ? `<button class="ibtn" data-act="${esc(id)}">See actual size</button>` : ''}</div>`;
  $('info').hidden = false;
  viewer.flashPart(id);
}

/* ---------- moving between steps ---------- */
// j: sub-step of step i (-1 = its last one, when going back)
const subCount = i => (i > 0 ? viewer.subsOf(i).length || 1 : 1);
function go(i, j = 0) { done = false; cur = Math.max(0, Math.min(guide.steps.length, i)); sub = j < 0 ? subCount(cur) - 1 : Math.min(j, subCount(cur) - 1); render(); }
function finish() { done = true; cur = guide.steps.length; render(); }
function forward() { if (sub < subCount(cur) - 1) go(cur, sub + 1); else if (cur === guide.steps.length) finish(); else go(cur + 1); }
function back() { if (done) go(guide.steps.length, -1); else if (sub > 0) go(cur, sub - 1); else go(cur - 1, -1); }
$('prev').onclick = back;
$('next').onclick = () => (done ? go(0) : forward());
$('progress').onclick = e => { const i = e.target.dataset?.i; if (i != null) go(+i); };
$('tabs').onclick = e => {
  const t = e.target.closest('[data-tab]')?.dataset.tab; if (!t || !guide) return;
  if (t === 'parts') go(0);
  else if (t === 'done') finish();
  else go(cur > 0 ? cur : Math.max(1, parseInt(store.get('bw-last-' + guide.id), 10) || 1));
};

/* ---------- 3D view controls ---------- */
$('b-labels').onclick = () => { const v = $('b-labels').getAttribute('aria-pressed') !== 'true'; $('b-labels').setAttribute('aria-pressed', v); viewer.setLabels(v); };
$('b-sizes').onclick = () => { const v = $('b-sizes').getAttribute('aria-pressed') !== 'true'; $('b-sizes').setAttribute('aria-pressed', v); viewer.setSizes(v); };
function updatePauseButton() {
  const paused = viewer.animationPaused;
  const btn = $('b-pause');

  btn.querySelector('span').textContent = paused ? 'Resume' : 'Pause';
  btn.querySelector('.i-pause').toggleAttribute('hidden', paused);
  btn.querySelector('.i-play').toggleAttribute('hidden', !paused);
  btn.setAttribute('aria-pressed', String(paused));
  btn.title = paused ? 'Resume animation (P)' : 'Pause animation (P)';
}

$('b-pause').onclick = () => {
  viewer.toggleAnimationPause();
  updatePauseButton();
};

const speedButton = $('b-speed');
const speedMenu = $('speed-menu');
const speedControl = $('speed-control');

function closeSpeedMenu() {
  speedMenu.hidden = true;
  speedButton.setAttribute('aria-expanded', 'false');
}

speedButton.onclick = () => {
  speedMenu.hidden = !speedMenu.hidden;
  speedButton.setAttribute('aria-expanded', String(!speedMenu.hidden));
};

document.addEventListener('click', e => {
  if (!speedControl.contains(e.target)) {
    closeSpeedMenu();
  }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !speedMenu.hidden) {
    closeSpeedMenu();
    speedButton.focus();
  }
});

const speedOptions = speedMenu.querySelectorAll('[data-speed]');

function updateSpeedControl(speed) {
  $('speed-value').textContent = `${speed}×`;
  speedButton.setAttribute('aria-label', `Animation speed: ${speed}×`);

  speedOptions.forEach(option => {
    const active = Number(option.dataset.speed) === speed;
    option.classList.toggle('active', active);
    option.setAttribute('aria-pressed', String(active));
  });
}

speedOptions.forEach(option => {
  option.onclick = () => {
    const speed = Number(option.dataset.speed);
    viewer.setAnimationSpeed(speed);
    updateSpeedControl(speed);
    closeSpeedMenu();
    speedButton.focus();
  };
});

updateSpeedControl(1);

$('b-replay').onclick = () => {
  viewer.replay();
  updatePauseButton();
};
$('b-zoom').onclick = () => { const v = $('b-zoom').getAttribute('aria-pressed') !== 'true'; $('b-zoom').setAttribute('aria-pressed', v); viewer.setDetail(v); };
$('z-in').onclick = () => viewer.zoomBy(0.72);
$('z-out').onclick = () => viewer.zoomBy(1 / 0.72);
$('z-fit').onclick = () => { viewer.goCam(false); $('z-fit').classList.remove('moved'); };

// how to move the view: a tip the first time, and the ? button any time
const COACH = TOUCH
  ? ['Drag to turn', 'Pinch to zoom', 'Two fingers to move', 'Double-tap to centre']
  : ['Drag to turn', 'Scroll to zoom', 'Right-drag or <kbd>Shift</kbd>-drag to move', 'Double-click to centre', '<kbd>←</kbd><kbd>→</kbd> steps'];
const HELP = TOUCH
  ? [['Read aloud', 'Hear each step when it opens'], ['Drag', 'Turn the view'], ['Pinch', 'Zoom in or out'], ['Two-finger drag', 'Move the view'], ['Double-tap', 'Turn around that point'], ['Tap a part', 'See its letter and name']]
  : [['<kbd>V</kbd>', 'Read each step aloud, on or off'], ['<kbd>S</kbd>', 'Say it again, or stop'], ['Drag', 'Turn the view'], ['Scroll or pinch', 'Zoom toward the pointer'], ['Right-drag, <kbd>Shift</kbd>-drag', 'Move the view'], ['Double-click', 'Turn around that point'],
     ['<kbd>+</kbd><kbd>−</kbd>', 'Zoom in or out'], ['<kbd>0</kbd>', "Back to the step's view"], ['<kbd>R</kbd>', 'Replay the step'], ['<kbd>P</kbd>', 'Pause or resume the animation'], ['<kbd>,</kbd><kbd>.</kbd>', 'Step backward or forward by 0.05 seconds'], ['<kbd>L</kbd>', 'Labels on or off'], ['<kbd>M</kbd>', 'Sizes from the manual on or off'], ['<kbd>←</kbd><kbd>→</kbd>', 'Previous or next step']];
$('coach-list').innerHTML = COACH.map(t => `<li>${t}</li>`).join('');
$('help-list').innerHTML = HELP.map(([k, v]) => `<li><span>${k}</span><span>${v}</span></li>`).join('');
function showCoach() { $('hint').hidden = store.get('bi-coach') === '1'; }
$('coach-x').onclick = () => { $('hint').hidden = true; store.set('bi-coach', '1'); layoutStage(); if (!viewer.moved) viewer.goCam(false); };

addEventListener('keydown', e => {
  if ($('view-build').hidden || !guide) return;
  if (!$('pd').hidden) { if (e.key === 'Escape') closeDrawer(); return; }
  if (!$('ov').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
  const k = e.key;
  if (k === 'ArrowRight') { if (done) return; forward(); }
  else if (k === 'ArrowLeft') back();
  else if (k === '+' || k === '=') viewer.zoomBy(0.72);
  else if (k === '-' || k === '_') viewer.zoomBy(1 / 0.72);
  else if (k === '0') $('z-fit').click();
  else if (k === 'r' || k === 'R') {
    viewer.replay();
    updatePauseButton();
  }
  else if ((k === ',' || k === '.') && !done && cur > 0 && !RM) {
    viewer.stepAnimation(k === ',' ? -0.05 : 0.05);
    updatePauseButton();
  }
  else if ((k === 'p' || k === 'P') && !done && cur > 0 && !RM) {
    viewer.toggleAnimationPause();
    updatePauseButton();
  }
  else if ((k === 'v' || k === 'V') && reader.supported) $('b-read').click();
  else if ((k === 's' || k === 'S') && reader.state.on) $('b-again').click();
  else if (k === 'l' || k === 'L') $('b-labels').click();
  else if ((k === 'm' || k === 'M') && !$('b-sizes').hidden) $('b-sizes').click();
  else return;
  e.preventDefault();
});

document.addEventListener('click', e => {
  if (!guide) return;
  const t = e.target.closest?.('[data-tick]');
  if (t) {
    const id = t.dataset.tick, on = !ticks.has(id);
    on ? ticks.add(id) : ticks.delete(id);
    t.setAttribute('aria-checked', on);
    store.set('bi-ticks-' + guide.id, JSON.stringify([...ticks]));
    const n = $('found-n'); if (n) n.textContent = `Found ${boxIds().filter(x => ticks.has(x)).length} of ${boxIds().length}`;
    return;
  }
  const a = e.target.closest?.('[data-act]'), f = e.target.closest?.('[data-find]');
  const inDrawer = !!e.target.closest?.('#pd');
  if (a) { if (inDrawer) { closeDrawer(false); $('b-parts').focus(); } openActual(a.dataset.act, guide.parts[a.dataset.act]); return; }
  if (f) {
    if (inDrawer) closeDrawer();
    const id = f.dataset.find;
    showInfo(id, !viewer.isVisible(id) && first[id] > cur ? `Comes in at step ${first[id]}` : '');
  }
});

// "Stuck on this step?" → server → Claude
$('ask-form').addEventListener('submit', async e => {
  e.preventDefault();
  const q = $('ask-input').value.trim(); if (!q || !guide) return;
  const out = $('ask-out'); out.hidden = false; out.textContent = 'Thinking…'; $('ask-btn').disabled = true;
  try {
    const r = await api('/api/ask', { method: 'POST', body: { guide: guide.id, step: cur, question: q } });
    out.textContent = (await r.json()).answer;
  } catch (err) { out.textContent = err.message || 'Could not get an answer.'; }
  finally { $('ask-btn').disabled = false; }
});

// the 3D view draws only while the build screen is open
export function setBuildActive(v) { if (viewer) viewer.paused = !v; if (!v) { closeDrawer(false); reader.stop(); } }
export function onBuildShown() { if (!viewer) return; placeCoach(); layoutStage(); viewer.goCam(true); }
