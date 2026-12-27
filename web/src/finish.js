// "What colour is yours?": the colour choice in the parts check and in the All parts drawer. One manual serves every
// colour of a product, so only the person knows theirs. The choice is kept on this device (localStorage, like the
// ticks), works signed out, can be skipped, and changes the 3D view and the part pictures at once.
import { COMMON, TONES, defaultFinish, finishFromChoice, finishKind, lookValues, rolesIn } from './finishes.js';
import { swatchUrl } from './grain.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } }, drop(k) { try { localStorage.removeItem(k); } catch { /* storage blocked */ } } };
const narrow = matchMedia('(max-width: 959px)'); // on phones the choice starts closed: the parts list comes first
const keyOf = g => 'bi-finish-' + g.id;

let guide = null, choice = {}, changed = () => {};

/** Start with a guide: reads this device's choice and returns the finish to draw (null = plain wood, as without one).
 *  onChange(finish) is called each time the person picks another colour. */
export function openFinish(g, onChange) {
  guide = g; changed = onChange;
  try { choice = JSON.parse(store.get(keyOf(g)) || '{}') || {}; } catch { choice = {}; }
  if (!finishFromChoice(g, choice)) choice = {}; // a listed colour that is no longer in the guide
  return current();
}
const current = () => finishFromChoice(guide, choice) || defaultFinish(guide);

const ROLES = { front: 'Doors and drawer fronts', top: 'Top board' };
const nameNow = () => {
  const f = finishFromChoice(guide, choice);
  if (!f) return '';
  const extra = Object.keys(ROLES).filter(r => choice[r]).map(r => `${ROLES[r].toLowerCase()}: ${TONES[choice[r].slice(2)].name.toLowerCase()}`);
  return [f.name, ...extra].join(', ');
};
// the picture of a finish: its board colour, and its second colour as a band when it has one
function face(f) {
  const main = lookValues(f.body || f.front || f.top || Object.values(f.parts)[0]), second = [f.front, f.top, ...Object.values(f.parts || {})].map(lookValues).find(l => l && l.color !== main.color);
  return `<span class="fin-sw" style="background-image:url(${swatchUrl(main)})">${second ? `<i style="background-image:url(${swatchUrl(second)})"></i>` : ''}</span>`;
}
const option = (group, value, name, pic, on) => `<label class="fin-opt"><input type="radio" name="${group}" value="${esc(value)}"${on ? ' checked' : ''}>${pic}<span>${esc(name)}</span></label>`;
// a few colours in the closed heading: what is behind it, without opening it
const hint = kind => `<span class="fin-hint" aria-hidden="true">${({ wood: ['white', 'oak', 'walnut', 'black'], fabric: ['beige', 'grey', 'brown', 'black'], metal: ['white', 'grey', 'green', 'black'] }[kind]).map(t => `<i style="background-image:url(${swatchUrl(lookValues(t))})"></i>`).join('')}</span>`;
const NONE = '<span class="fin-sw none"></span>';

/** The choice as HTML. where = "step" | "drawer": the two can be on the page together. "" when nothing in the guide is
 *  coloured by a finish (a fan, a metal rack). */
export function finishPicker(where) {
  const kind = guide && finishKind(guide);
  if (!kind) return '';
  const shown = defaultFinish(guide), only = !!shown && !shown.shown, id = `fin-${where}`; // only = sold in one colour
  const listed = only ? [] : guide.finishes || [];
  // a common colour that a listed one already is, is not offered twice
  const same = new Set((guide.finishes || []).filter(f => typeof f.body === 'string' && !f.front && !f.top && !f.parts).map(f => f.body));
  const tones = COMMON[kind].filter(t => !same.has(t)), main = choice.main || '';
  const pages = [...new Set((guide.finishes || []).filter(f => f.url).map(f => f.url))], roles = kind === 'wood' ? rolesIn(guide) : new Set();
  const tone = (group, t, value) => option(group, `t:${t}`, TONES[t].name, face({ body: t }), value === `t:${t}`);
  const link = words => `<a href="${esc(pages[0])}" target="_blank" rel="noopener noreferrer nofollow">${words}</a>`;
  const from = pages.length ? `Colours listed on the ${link("product's web page")}` : 'Colours in the manual';
  const extra = Object.keys(ROLES).filter(r => roles.has(r) && roles.has('body'));
  const set = Object.keys(ROLES).some(r => choice[r]);
  return `<details class="fin" data-fin="${where}"${where === 'step' && !main && !narrow.matches ? ' open' : ''}>
    <summary><span class="fin-h">What colour is yours?</span><span class="fin-now" data-fin-now>${esc(nameNow())}</span>${hint(kind)}</summary>
    <p class="fin-p">${only ? `The ${pages.length ? link("product's web page") : 'manual'} lists one colour, ${esc(shown.name.toLowerCase())}, so the 3D view uses it. Pick yours if it is different. Screen colours are close, never exact.` : shown ? `The 3D view starts in the manual's colour, ${esc(shown.name.toLowerCase())}. Pick yours if it is different. Screen colours are close, never exact.` : 'Pick the closest one and the 3D view changes to match. Screen colours are close, never exact. You can skip this.'}</p>
    ${listed.length ? `<fieldset class="fin-set"><legend>${from}</legend><div class="fin-grid">${listed.map(f => option(`${id}-main`, `f:${f.name}`, f.name, face(f), main === `f:${f.name}`)).join('')}</div></fieldset>` : ''}
    <fieldset class="fin-set"><legend${listed.length ? '' : ' class="sr"'}>${listed.length ? 'Other colours' : 'Colour'}</legend><div class="fin-grid">${option(`${id}-main`, '', only ? shown.name : shown ? 'As in the manual' : 'Not sure', shown ? face(shown) : NONE, !main)}${tones.map(t => tone(`${id}-main`, t, main)).join('')}</div></fieldset>
    ${extra.length ? `<details class="fin-more"${set ? ' open' : ''}${main ? '' : ' hidden'}><summary>${extra.length > 1 ? 'Top or fronts' : extra[0] === 'top' ? 'Top' : 'Fronts'} in another colour?</summary>
      ${extra.map(r => `<fieldset class="fin-set"><legend>${ROLES[r]}</legend><div class="fin-grid">${option(`${id}-${r}`, '', 'Same', NONE, !choice[r])}${COMMON.wood.map(t => tone(`${id}-${r}`, t, choice[r])).join('')}</div></fieldset>`).join('')}</details>` : ''}
  </details>`;
}

document.addEventListener('change', e => {
  const box = e.target.closest?.('[data-fin]');
  if (!box || !guide || e.target.type !== 'radio') return;
  const role = e.target.name.split('-').pop();
  choice = { ...choice, [role]: e.target.value };
  if (!choice.main) choice = {};
  for (const k of Object.keys(choice)) if (!choice[k]) delete choice[k];
  choice.main ? store.set(keyOf(guide), JSON.stringify(choice)) : store.drop(keyOf(guide));
  // the other copy of the choice, and what this one shows, follow without being drawn again (the keyboard stays put)
  document.querySelectorAll('[data-fin]').forEach(d => {
    d.querySelectorAll('input[type="radio"]').forEach(i => { i.checked = i.value === (choice[i.name.split('-').pop()] || ''); });
    d.querySelector('[data-fin-now]').textContent = nameNow();
    const more = d.querySelector('.fin-more');
    if (more) more.hidden = !choice.main;
  });
  changed(current());
});
