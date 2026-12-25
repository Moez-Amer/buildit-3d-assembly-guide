// The way a board travels to its place, and whether it really stays clear of the boards already there. Viewer.planSlides
// plans with upright boxes and leaves out the turn on the way; that is enough for most boards. In sub-steps every board
// is seen coming in on its own, close up, so there the way is measured as it is drawn, with turned boxes, and mended
// where it cuts through another board (clearWays).
import * as THREE from 'three';

const PI = Math.PI;
export const SLIDE = 0.55; // share of a slide-in move spent getting to the spot outside; the rest is the straight way in
/** The trip from a to the spot outside b: a line, or with via (Viewer.clearTrip) a curve that ends coming in from further out. */
export const tripTo = (v, a, b, via, q) => via
  ? v.copy(a).multiplyScalar((1 - q) ** 2).addScaledVector(via, 2 * q * (1 - q)).addScaledVector(b, q * q)
  : v.lerpVectors(a, b, q);

const _turn = new THREE.Quaternion(), _inv = new THREE.Quaternion(), _part = new THREE.Quaternion(), _mid = new THREE.Vector3(); // reused every frame

const LIFTED = 0.25; // share of a carried trip (k.carry) spent going straight up, and coming straight down again
const ramp = (q, a, b) => { const t = Math.min(1, Math.max(0, (q - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Sets P and Q to where a board is at p (0–1) of its move from keyframe prev to keyframe k. arc: how high it is carried.
 *  k.slide = the spot outside its place it goes to first; k.via, k.lift = the detour there; k.turn = [from, to], the
 *  part of that trip in which it turns (the whole trip without it); k.carry = mm it is lifted straight up first, then
 *  carried across and set down, for a trip over tall boards; k.rigid = it moves as one with its group. */
export function poseOnWay(P, Q, prev, k, p, arc) {
  const slide = k.slide, u = slide ? Math.min(1, p / SLIDE) : p, r = slide ? Math.max(0, (p - SLIDE) / (1 - SLIDE)) : 0;
  const q = k.carry ? ramp(u, LIFTED, 1 - LIFTED) : u; // how far across it is
  const up = k.carry ? k.carry * Math.min(ramp(u, 0, LIFTED), 1 - ramp(u, 1 - LIFTED, 1)) : Math.sin(u * PI) * (k.lift ?? Math.max(arc, k.rigid?.lift || 0));
  const tq = k.turn ? Math.min(1, Math.max(0, (q - k.turn[0]) / (k.turn[1] - k.turn[0]))) : q;
  if (k.rigid) {
    // turned over or stood up with its group: about the group's centre, so the boards stay joined on the way
    _turn.copy(k.Q).multiply(_inv.copy(prev.Q).invert());
    _part.identity().slerp(_turn, tq);
    const c = slide ? (p < SLIDE ? tripTo(_mid, k.rigid.XA, slide, k.via, q) : _mid.lerpVectors(slide, k.rigid.XB, r)) : _mid.lerpVectors(k.rigid.XA, k.rigid.XB, q);
    P.copy(prev.P).sub(k.rigid.XA).applyQuaternion(_part).add(c);
    P.y += up;
  } else {
    if (slide) p < SLIDE ? tripTo(P, prev.P, slide, k.via, q) : P.lerpVectors(slide, k.P, r);
    else P.lerpVectors(prev.P, k.P, q);
    if (arc) P.y += up;
  }
  Q.copy(prev.Q).slerp(k.Q, tq);
}

const box = () => ({ c: new THREE.Vector3(), u: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], h: [0, 0, 0], r: 0 });
const setBox = (b, P, Q, size) => {
  b.c.copy(P); b.h = size.map(x => x / 2); b.r = Math.hypot(...b.h);
  b.u[0].set(1, 0, 0).applyQuaternion(Q); b.u[1].set(0, 1, 0).applyQuaternion(Q); b.u[2].set(0, 0, 1).applyQuaternion(Q);
  return b;
};
const reachOf = (b, x) => b.h[0] * Math.abs(b.u[0].dot(x)) + b.h[1] * Math.abs(b.u[1].dot(x)) + b.h[2] * Math.abs(b.u[2].dot(x));
const _t = new THREE.Vector3(), _x = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
/** How deep two turned boxes are in each other in mm (separating axes); 0 = clear of each other. */
export function depth(A, B) {
  _t.copy(B.c).sub(A.c);
  if (_t.length() >= A.r + B.r) return 0;
  let best = Infinity;
  const along = x => { const d = reachOf(A, x) + reachOf(B, x) - Math.abs(_t.dot(x)); if (d < best) best = d; return d > 0; };
  for (const x of A.u) if (!along(x)) return 0;
  for (const x of B.u) if (!along(x)) return 0;
  for (const a of A.u) for (const b of B.u) { _x.copy(a).cross(b); const l = _x.length(); if (l > 1e-3 && !along(_x.multiplyScalar(1 / l))) return 0; }
  return best;
}

// a little is meant (a tenon in its slot, a tongue in its groove): more than this counts, and more than where it ends
const MEANT = 5, STEPS = 100;

/** Does the way as drawn cut through a board already there? units: members [{prev, k, size, arc}] moving together,
 *  walls: turned boxes (wallBox). */
export function cuts(members, walls, floor = false) {
  const P = new THREE.Vector3(), Q = new THREE.Quaternion(), b = box();
  const low = () => b.c.y - reachOf(b, _up);
  const ends = members.map(m => { setBox(b, m.k.P, m.k.Q, m.size); const y = low(); const at = walls.map(w => depth(b, w)); setBox(b, m.prev.P, m.prev.Q, m.size); return { at, y: Math.min(y, low(), 0) }; });
  for (let i = 1; i < STEPS; i++) for (let n = 0; n < members.length; n++) {
    const m = members[n];
    poseOnWay(P, Q, m.prev, m.k, i / STEPS, m.arc); setBox(b, P, Q, m.size);
    if (floor && low() < ends[n].y - 5) return true;
    for (let w = 0; w < walls.length; w++) { const d = depth(b, walls[w]); if (d > MEANT && d > ends[n].at[w] + 3) return true; }
  }
  return false;
}
export const wallBox = (k, size) => setBox(box(), k.P, k.Q, size);

const TURNS = [null, [0, 0.6], [0.25, 0.7]];
const LIFTS = [0, 150, 300, 500, 800, 1200];
const ROUND = [[0, 0], [200, 0], [500, 0], [200, 400], [200, -400], [500, 900], [500, -900]];
const FIELDS = ['slide', 'via', 'lift', 'turn', 'carry'];

/** Mends the way of a unit that cuts through a board already there: the smallest change that clears them all. It turns
 *  earlier, is carried higher or round one side, or, if its last part is what cuts, comes straight in from another free
 *  side (sides: directions, best first); last of all it is lifted over everything. Nothing free: left as it was, and
 *  the audit (scripts/audit-3d.mjs) reports it. Returns whether it changed. */
export function clearWay(members, walls, sides) {
  if (!cuts(members, walls)) return false;
  const k0 = members[0].k, was = members.map(({ k }) => ({ ...k }));
  const set = (k, x) => { for (const f of FIELDS) if (x[f] == null) delete k[f]; else k[f] = x[f]; };
  const goal = k0.rigid ? k0.rigid.XB : k0.P, from = k0.rigid ? k0.rigid.XA : members[0].prev.P;
  const base = k0.lift ?? Math.max(members[0].arc, k0.rigid?.lift || 0);
  // its length along d, and the height it must be lifted to pass over every board there, whichever way it is turned
  const long = d => { let lo = Infinity, hi = -Infinity; for (const { k, size } of members) { const b = wallBox(k, size), r = reachOf(b, d), c = b.c.dot(d); lo = Math.min(lo, c - r); hi = Math.max(hi, c + r); } return hi - lo; };
  const top = Math.max(...walls.map(w => w.c.y + reachOf(w, _up)));
  const over = Math.max(...members.map(m => top + Math.hypot(...m.size) / 2 - Math.min(m.prev.P.y, k0.slide ? k0.slide.y : m.k.P.y))) + 60;
  const outs = [{ slide: k0.slide || null, cost: 0 }];
  sides.forEach((d, i) => { for (const reach of [80, long(d) + 60]) outs.push({ slide: goal.clone().addScaledVector(d, reach), d, cost: 300 + 150 * i + reach / 4 }); });
  const tries = [];
  for (const o of outs) {
    for (const [i, turn] of TURNS.entries()) for (const up of LIFTS) for (const [D, W] of o.slide ? ROUND : [[0, 0]])
      tries.push({ o, turn, up, D, W, cost: o.cost + 60 * i + up + D / 2 + Math.abs(W) });
    // into the spot outside through another side: under a shelf from the front, then up
    if (o.d) for (const s of sides) if (Math.abs(s.dot(o.d)) < 0.5) for (const W of [500, 1200]) for (const turn of [TURNS[1], TURNS[2]])
      tries.push({ o, turn, up: 0, via: o.slide.clone().addScaledVector(s, W), cost: o.cost + 200 + W });
    tries.push({ o, turn: [LIFTED, 1 - LIFTED], carry: over, cost: o.cost + 1500 });
  }
  tries.sort((a, b) => a.cost - b.cost);
  for (const t of tries) {
    let { via = null } = t;
    if (t.D || t.W) {
      const out = t.o.slide.clone().sub(goal).normalize(), way = t.o.slide.clone().sub(from).setY(0);
      const side = way.lengthSq() > 1 ? new THREE.Vector3(way.z, 0, -way.x).normalize() : new THREE.Vector3(out.z, 0, -out.x).normalize();
      via = t.o.slide.clone().addScaledVector(out, t.D).addScaledVector(side, t.W);
    }
    for (const { k } of members) set(k, { slide: t.o.slide, via, lift: t.up ? base + t.up : null, turn: t.turn, carry: t.carry });
    if (!cuts(members, walls, true)) return true;
  }
  members.forEach(({ k }, i) => set(k, was[i]));
  return false;
}
