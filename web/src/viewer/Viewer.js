// Data-driven 3D assembly viewer. Feed it a normalized guide (see ../guide.js).
// Step 0 is "check your parts": every board lies on the floor. Step n (1..N) plays guide.steps[n-1].
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { makeMaterials, makeBody, makeHardware, makeTurnArrow, dirQuat, shapeQuat, fittingQuat, SELF_TURNING, dirVec, snapToFace, washerThick, HOLE_FOR, FOOT_PAD } from './parts3d.js';
import { PANEL, isFamily, pegHole, pegReach, intoEdge } from '../guide.js';
import { FAMILY_KINDS } from '../fittings.js';
import { splitStep, FASTENER } from '../substeps.js';
import { defaultFinish, lookFor } from '../finishes.js';
import { dress, markNew } from './finish3d.js';
import { tripTo, poseOnWay, clearWay, wallBox } from './trips.js';
import { orderBoards, grooved } from '../order.js';
import { toolType } from '../tools.js';

const PI = Math.PI;
const DUR = 1.3;
const _mid = new THREE.Vector3(), _leafA = new THREE.Matrix4(); // reused every frame
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
// dark parts need a stronger glow, or the yellow mixes with the black into brown and the part looks brown
const glowGain = m => { const c = m.color || new THREE.Color(1, 1, 1), l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; return 1 + 2.6 * Math.max(0, 0.6 - l); };
// head height of a screw or bolt, as the hardware models draw it (parts3d.js)
const headHeight = p => p.kind === 'allen_bolt' ? (p.d_mm || 6) : p.kind === 'bolt' ? (p.d_mm || 6) * 0.66 : 1.7 * (p.d_mm || 3.8) / 3.8;
// small pieces that get a dashed line to their hole, as in a paper manual (shaped fittings and brackets are big enough)
const PATH_KINDS = new Set(['dowel', 'cam_screw', 'cam_lock', 'nail', 'shelf_pin', 'screw', 'bolt', 'allen_bolt', 'washer', 'nut', 'cap', 'knob', 'foot', ...FAMILY_KINDS]);
const UP_ROT = { '+y': [0, 0, 0], '-y': [PI, 0, 0], '+x': [0, 0, PI / 2], '-x': [0, 0, -PI / 2], '+z': [-PI / 2, 0, 0], '-z': [PI / 2, 0, 0] };
const HINGE = /hinge|scharnier|charni[eè]re/i;
const ONE = new THREE.Vector3(1, 1, 1);
/** Moves the meshes made from the given shape primitives into a group of their own inside g (same place on screen), so
 *  they can turn on their own (a hinge's leaf). Returns that group. */
function leafPivot(g, prims) {
  const pivot = new THREE.Group(), moving = [];
  g.updateMatrixWorld(true);
  const toG = g.matrixWorld.clone().invert();
  g.traverse(m => { if (m.userData.prim != null && prims.has(m.userData.prim)) moving.push(m); });
  for (const m of moving) { m.matrixWorld.clone().premultiply(toG).decompose(m.position, m.quaternion, m.scale); pivot.add(m); }
  g.add(pivot);
  return pivot;
}

const NONE = [];

export class Viewer {
  constructor(canvas, labelsEl, { colors, reducedMotion = false, sizes = false, split = false, paths = false } = {}) {
    this.canvas = canvas; this.labelsEl = labelsEl; this.colors = colors; this.RM = reducedMotion;
    this.showSizes = sizes; // printed distances as dimension lines (build screen only)
    this.split = split; // big steps as sub-steps (build screen only; ../substeps.js)
    this.paths = paths; // dashed lines from new pieces to their holes (build screen only)
    this.cur = 0; this.sub = 0; this.detail = true; this.showLabels = true; this.objs = []; this.byKey = {}; this.t0 = 0;
    this.animationPaused = false;
    this.pausedAt = 0;
    this.animationSpeed = 1;
    this.onPick = null; this.flash = null; this.tween = null;

    const R = this.R = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    R.setPixelRatio(Math.min(devicePixelRatio, 2)); R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
    const S = this.S = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(32, 1, 0.005, 40);
    S.add(new THREE.HemisphereLight(0xffffff, 0x7d8178, 0.62 * PI));
    const sun = this.sun = new THREE.DirectionalLight(0xffffff, 0.7 * PI);
    sun.position.set(1.2, 3, 2.2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004;
    Object.assign(sun.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5, near: 0.5, far: 9 });
    S.add(sun);
    const fill = new THREE.DirectionalLight(0xfff4e6, 0.25 * PI); fill.position.set(-2, 1.5, -1.5); S.add(fill);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.2 }));
    floor.rotation.x = -PI / 2; floor.receiveShadow = true; S.add(floor);
    this.root = new THREE.Group(); this.root.scale.setScalar(0.001); S.add(this.root);
    this.M = makeMaterials(colors);

    // Camera: drag turns; right-drag, middle-drag or Shift/Ctrl/Cmd-drag moves (pans); the wheel, a trackpad scroll or
    // pinch zooms toward the point under the pointer; two fingers on a touch screen pinch and move; double-click centres.
    const C = this.ctrl = new OrbitControls(this.cam, canvas);
    C.enableDamping = true; C.dampingFactor = 0.12; C.rotateSpeed = 0.85; C.panSpeed = 1;
    // the camera may go under the piece to see screws put in from below; the floor only draws shadows and is not
    // drawn from underneath, so it never hides anything
    C.maxPolarAngle = PI * 0.92; C.minDistance = 0.05; this.maxDist = C.maxDistance = 8;
    C.enableZoom = false; // our own zoom below: toward the pointer and smooth on mice and trackpads alike
    C.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    C.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    C.addEventListener('start', () => { this.tween = null; this.moved = true; canvas.classList.add('dragging'); this.onMove?.(); });
    C.addEventListener('end', () => canvas.classList.remove('dragging'));
    this.moved = false; this.zoomGoal = null; this.insets = { top: 0, right: 0, bottom: 0, left: 0 };
    canvas.addEventListener('wheel', e => {
      if (!C.enabled) return; // the landing page preview lets the page scroll
      e.preventDefault();
      const px = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
      // a trackpad pinch arrives as a ctrl+wheel with small steps; a mouse notch is about 100 px
      const f = Math.exp(Math.max(-150, Math.min(150, px)) * (e.ctrlKey ? 0.012 : 0.0024));
      this.zoomBy(f, e.clientX, e.clientY);
    }, { passive: false });
    // Shift shows the "move" cursor, because Shift-drag pans
    const shift = e => canvas.classList.toggle('panning', e.shiftKey || e.ctrlKey || e.metaKey);
    addEventListener('keydown', shift); addEventListener('keyup', shift);

    // tap to identify; double-click (or double-tap) to turn around the point you clicked
    const ray = new THREE.Raycaster(), ptr = new THREE.Vector2(); let down = null;
    const hitAt = (x, y) => {
      const r = canvas.getBoundingClientRect();
      ptr.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ptr, this.cam);
      for (const h of ray.intersectObjects(this.root.children, true)) {
        if (!h.object.isMesh) continue;
        let o = h.object; while (o && !o.userData.obj) o = o.parent;
        if (o && o.visible && o.userData.obj.part) return { obj: o.userData.obj, point: h.point };
      }
      return null;
    };
    canvas.addEventListener('pointerdown', e => (down = [e.clientX, e.clientY, e.button]));
    canvas.addEventListener('pointerup', e => {
      if (!down || down[2] !== 0 || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
      this.onPick?.(hitAt(e.clientX, e.clientY)?.obj.part || null);
    });
    canvas.addEventListener('dblclick', e => {
      if (!C.enabled) return;
      const h = hitAt(e.clientX, e.clientY);
      if (h) { this.centreOn(h.point, 0.7); this.moved = true; this.onMove?.(); }
    });

    // a resize (phone toolbar showing or hiding, window dragged) keeps a view the user set up; otherwise it re-frames
    this.resize(); addEventListener('resize', () => { this.resize(); if (this.guide && !this.moved) this.goCam(true); });
    // paused while its screen is hidden, so two viewers (landing page, build screen) never both draw
    this.paused = false;
    const loop = now => { requestAnimationFrame(loop); if (!this.paused) this.frame(now); };
    requestAnimationFrame(loop);
  }

  /* ---------- building the scene from a guide ---------- */
  /** finish: the colour the boards are drawn in (../finishes.js); left out = what the manual itself pictures, if anything. */
  load(guide, finish = defaultFinish(guide)) {
    this.guide = guide; this.N = guide.steps.length;
    while (this.root.children.length) this.root.remove(this.root.children[0]);
    this.objs = []; this.byKey = {}; this.matCache = {}; this.faded = null;
    const P = guide.parts;

    // holes per panel: explicit + made by hardware
    const holesOf = {};
    guide.panels.forEach(p => (holesOf[p.key] = []));
    guide.holes.forEach(h => holesOf[h.panel]?.push(h));
    // a hole the guide already lists (a hinge's cup hole, often) is not drawn twice
    const listed = (key, face, at, d) => holesOf[key].some(o => o.face === face && o.d >= d - 0.5 && Math.hypot(...o.at.map((v, i) => v - at[i])) < 1);
    guide.hardware.forEach(h => { const d = HOLE_FOR[P[h.part].kind] || 0; if (d && !listed(h.panel, h.dir, h.at, d)) holesOf[h.panel].push({ face: h.dir, at: h.at, d }); });
    // the holes the dowels and cam screws go into in the board they join: a real board comes with them drilled
    for (const h of guide.hardware) {
      const m = pegHole(h, P, guide.panels);
      if (m && holesOf[m.panel] && !holesOf[m.panel].some(o => o.face === m.face && Math.hypot(...o.at.map((v, i) => v - m.at[i])) < 4)) holesOf[m.panel].push(m);
    }
    this.holesOf = holesOf;

    // panels: final pose, then a flat "on the floor" pose for step 0
    const finalBox = new THREE.Box3();
    const panels = guide.panels.map(p => {
      const size = P[p.part].size_mm || [400, 18, 300];
      const Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...p.rot.map(d => (d * PI) / 180)));
      const box = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(...size));
      box.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p.pos), Q, new THREE.Vector3(1, 1, 1)));
      finalBox.union(box);
      return { p, size, Q };
    });
    this.finalBox = finalBox.isEmpty() ? new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(600, 800, 300)) : finalBox;
    // how far in and out the camera may go, from the size of the finished piece (metres; the scene is in mm × 0.001)
    const R = this.finalBox.getSize(new THREE.Vector3()).length() / 2000;
    this.ctrl.minDistance = Math.max(0.02, R * 0.04); this.maxDist = this.ctrl.maxDistance = Math.max(3, R * 9);

    // floor layout in front of the finished piece
    const fb = this.finalBox, rowMax = Math.max(1800, (fb.max.x - fb.min.x) * 2.4);
    let cx = fb.min.x - 250, cz = fb.max.z + 220, rowDepth = 0;
    // furniture from another box (in_box false) is not unpacked: it has no place on the floor
    const order = panels.filter(it => P[it.p.part].in_box !== false).sort((a, b) => a.p.step - b.p.step);
    for (const it of order) {
      // lay it flat with its busiest face up: the face that gets fittings while the board still lies here (the castors a
      // bottom board gets once the piece is built do not count, or it would lie with its connectors in the floor)
      const counts = {}, mine = guide.hardware.filter(h => h.panel === it.p.key), early = mine.filter(h => h.step <= it.p.step);
      if (early.length) early.forEach(h => (counts[h.dir] = (counts[h.dir] || 0) + 1));
      else {
        holesOf[it.p.key].forEach(h => (counts[h.face] = (counts[h.face] || 0) + 1));
        mine.forEach(h => (counts[h.dir] = (counts[h.dir] || 0) + 3));
      }
      // shaped parts (frames, seats) stand upright as they are built, which is easiest to recognise;
      // flat ones (grilles, blades, table tops) lie on their thin side so they do not hide the parts behind them
      const thin = it.size.indexOf(Math.min(...it.size)), flat = it.size[thin] < 0.35 * Math.max(...it.size);
      let up = P[it.p.part].shape ? (flat ? ['+x', '+y', '+z'][thin] : '+y') : Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
      if (!up) { const i = it.size.indexOf(Math.min(...it.size)); up = ['+x', '+y', '+z'][i]; }
      const TQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(...UP_ROT[up]));
      const fp = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(...it.size)).applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(TQ));
      const w = fp.max.x - fp.min.x, d = fp.max.z - fp.min.z, h = fp.max.y - fp.min.y;
      if (cx + w > fb.min.x - 250 + rowMax) { cx = fb.min.x - 250; cz += rowDepth + 60; rowDepth = 0; }
      it.trayP = new THREE.Vector3(cx + w / 2, h / 2, cz + d / 2); it.trayQ = TQ;
      cx += w + 60; rowDepth = Math.max(rowDepth, d);
    }

    // groups the manual builds in another position (lying flat, on its back): one turn for the whole group, then
    // set down on the floor under its final place (or at its pos). Each board uses it from its own step until "until".
    const boxAt = (it, P, Q) => new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(...it.size))
      .applyMatrix4(new THREE.Matrix4().compose(P, Q, ONE));
    const worldBox = it => boxAt(it, new THREE.Vector3(...it.p.pos), it.Q);
    const corners = b => [0, 1, 2, 3, 4, 5, 6, 7].map(i => new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));
    // the stretches of steps a board spends in a group's pose: from its own step (or the group's "from") until "until";
    // a board in several groups goes from one to the next, in the order they end
    const groups = guide.groups || [];
    const spansOf = it => {
      const out = []; let s = it.p.step;
      for (const gr of groups.filter(gr => gr.panels.includes(it.p.key) && gr.until > it.p.step).sort((a, b) => a.until - b.until)) {
        const a = Math.max(s, gr.from || 0);
        if (a >= gr.until) continue;
        out.push({ gr, a, b: gr.until }); s = gr.until;
      }
      return out;
    };
    panels.forEach(it => (it.spans = spansOf(it)));
    // a group set down under its final place must be clear of everything else on the floor while it lies there: boards
    // standing in their place (the seat turned upside down on top of the chair base), boards not unpacked yet, and other
    // groups lying at the same time (both cabinet sides prepared lying flat). Seen from above their outlines must not
    // overlap, so a group never lies inside another or under the piece, where it cannot be reached or seen.
    // Otherwise it goes beside the build, on the free spot nearest to it: floor that an earlier group has left is used
    // again. (Always one place further right, HEMNES' drawers ended up in a row 28 m long, out of the camera's reach.)
    const placed = new Map();
    const boxAtStep = (it, n) => {
      const sp = it.spans.find(x => x.a <= n && n < x.b);
      if (sp) { const pl = placed.get(sp.gr); return pl ? boxAt(it, pl.place(it).P, pl.place(it).Q) : null; }
      if (P[it.p.part].in_box === false) return it.p.step <= n ? worldBox(it) : null;
      return it.p.step <= n ? worldBox(it) : boxAt(it, it.trayP, it.trayQ);
    };
    const inWay = (a, b) => Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x) > 2 && Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z) > 2;
    const GAP = 250, besideX = this.finalBox.max.x + GAP;
    const placing = groups.map(gr => ({ gr, a: Math.min(...panels.flatMap(it => it.spans.filter(x => x.gr === gr).map(x => x.a))) }))
      .filter(x => Number.isFinite(x.a)).sort((x, y) => x.a - y.a || x.gr.until - y.gr.until);
    for (const { gr, a: first } of placing) {
      const mem = panels.filter(it => gr.panels.includes(it.p.key));
      const box = new THREE.Box3(); mem.forEach(it => box.union(worldBox(it)));
      const c = box.getCenter(new THREE.Vector3());
      const Rq = new THREE.Quaternion().setFromEuler(new THREE.Euler(...gr.rot.map(d => (d * PI) / 180)));
      const rb = new THREE.Box3(); mem.forEach(it => corners(worldBox(it)).forEach(v => rb.expandByPoint(v.sub(c).applyQuaternion(Rq))));
      const rc = rb.getCenter(new THREE.Vector3());
      let to = gr.pos ? new THREE.Vector3(...gr.pos) : c;
      const at = t => rb.clone().translate(new THREE.Vector3(t.x - rc.x, -rb.min.y, t.z - rc.z));
      // everything that is not in this pose while the group lies there: a board of the group may still lie in another pose
      // first (the left side prepared on its own while the carcass lies on its right side). Each place once.
      const others = new Map();
      for (let n = first; n < gr.until; n++) for (const it of panels) {
        const sp = it.spans.find(x => x.a <= n && n < x.b);
        if (sp?.gr === gr) continue;
        const loose = !sp && n < it.p.step, id = `${it.p.key}|${sp ? sp.gr.key : loose ? 'floor' : 'place'}`;
        if (others.has(id)) continue;
        const b = boxAtStep(it, n); if (b) others.set(id, { b, room: loose ? 0 : GAP }); // built pieces keep their distance
      }
      // in sub-steps the boards of one step go on one at a time: the later ones still lie on the floor meanwhile
      if (this.split) for (const it of panels) if (it.p.step >= first && it.p.step < gr.until && P[it.p.part].in_box !== false && !others.has(`${it.p.key}|floor`)) others.set(`${it.p.key}|floor`, { b: boxAt(it, it.trayP, it.trayQ), room: 0 });
      const taken = [...others.values()];
      if (!gr.pos && taken.some(o => inWay(o.b, at(to)))) {
        const w = rb.max.x - rb.min.x, d = rb.max.z - rb.min.z;
        // to the right of the build, level with it or further forward (behind it is the wall), next to what lies there
        const xs = [besideX, ...taken.map(o => o.b.max.x + GAP)].filter(x => x >= besideX);
        const zs = [c.z - d / 2, ...taken.map(o => o.b.max.z + GAP)].filter(z => z >= c.z - d / 2);
        const spots = [...new Set(xs.map(Math.round))].flatMap(x => [...new Set(zs.map(Math.round))].map(z => ({ x, z, far: x + w - besideX + Math.max(0, z - (c.z - d / 2)) })));
        spots.sort((p, q) => p.far - q.far || p.x - q.x);
        const free = spots.find(({ x, z }) => !taken.some(({ b, room }) => Math.min(x + w, b.max.x) - Math.max(x, b.min.x) > 2 - room && Math.min(z + d, b.max.z) - Math.max(z, b.min.z) > 2 - room));
        to = new THREE.Vector3(free.x + w / 2, 0, free.z + d / 2);
      }
      const shift = new THREE.Vector3(to.x - rc.x, -rb.min.y, to.z - rc.z);
      // the pose as one turn and shift of the finished piece (for turning the group over as one body)
      const T = { R: Rq, c, shift, half: box.getSize(new THREE.Vector3()).length() / 2 };
      placed.set(gr, { place: it => ({ P: new THREE.Vector3(...it.p.pos).sub(c).applyQuaternion(Rq).add(shift), Q: Rq.clone().multiply(it.Q), T, gk: gr.key }) });
    }
    // where a point of the finished piece is in a pose; the finished place itself is no turn and no shift
    const FINAL = { R: new THREE.Quaternion(), c: new THREE.Vector3(), shift: new THREE.Vector3(), half: 0 };
    const img = (T, X) => X.clone().sub(T.c).applyQuaternion(T.R).add(T.shift);
    // from one group pose to the next (turned over, stood up): the group's centre travels and the whole group turns
    // about it, lifted just enough that no corner dips through the floor on the way
    // (also from the finished place into a group that starts later, "from": the finished cabinet turned over)
    const rigidMove = (a, b) => {
      const G = a.gk ? a.T : b.T, XA = img(a.T, G.c), XB = img(b.T, G.c);
      return { key: a.gk || b.gk, XA, XB, lift: Math.max(0, G.half - Math.min(XA.y, XB.y) + 60) };
    };
    const keyframes = it => {
      const final = { P: new THREE.Vector3(...it.p.pos), Q: it.Q, T: FINAL };
      if (P[it.p.part].in_box === false) {
        // furniture from another box: hidden while unpacking; at step 1 it is simply there, a later one (the drawer,
        // the shelf) comes in from the front at its step, so that step shows what it does
        if (it.p.step <= 1) return [{ s: 1, ...final }];
        return [{ s: it.p.step, P: final.P.clone().add(new THREE.Vector3(0, 60, 420)), Q: it.Q }, { s: it.p.step, ...final }];
      }
      const kfs = [{ s: 0, P: it.trayP, Q: it.trayQ }];
      let s = it.p.step;
      for (const x of it.spans) {
        if (x.a > s) kfs.push({ s, ...final }); // stands as built until the manual turns it
        kfs.push({ s: x.a, ...placed.get(x.gr).place(it) }); s = x.b;
      }
      kfs.push({ s, ...final });
      for (let i = 2; i < kfs.length; i++) if (kfs[i - 1].gk || kfs[i].gk) kfs[i].rigid = rigidMove(kfs[i - 1], kfs[i]);
      return kfs;
    };

    for (const it of panels) {
      const part = P[it.p.part];
      const o = this.addObj({ key: it.p.key, part: it.p.part, kind: PANEL, parent: null, size: it.size,
        build: () => makeBody(part, holesOf[it.p.key], this.M),
        kfs: keyframes(it), arc: part.in_box === false ? 0 : 260 });
      if (part.in_box === false) { this.seeThrough(o); continue; }
      let ghost;
      if (part.shape) {
        // see-through copy of the real shape, so a curved part shows where it is going
        const gm = new THREE.MeshBasicMaterial({ color: this.colors.accent, transparent: true, opacity: 0.22, depthWrite: false });
        ghost = makeBody({ ...part }, [], this.M);
        ghost.traverse(m => { if (m.isMesh) { m.material = gm; m.castShadow = false; } if (m.isLineSegments) m.visible = false; });
      } else {
        ghost = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(...it.size)),
          new THREE.LineDashedMaterial({ color: this.colors.accent, dashSize: 14, gapSize: 10 }));
        ghost.computeLineDistances();
      }
      ghost.position.set(...it.p.pos); ghost.quaternion.copy(it.Q); ghost.visible = false;
      this.root.add(ghost); o.ghost = ghost;
    }
    const boxes = panels.map(it => ({ key: it.p.key, box: worldBox(it) }));
    this.order = {};
    this.planSlides(panels); this.planPegs(panels, boxes);
    // in sub-steps the boards of one step go on one at a time: a board already on is in the way of the next one, so the
    // ways in are planned again once the order is known
    if (this.split && this.planOrder(panels)) {
      for (const it of panels) { const o = this.byKey[it.p.key]; delete o.onto; delete o.ontoDepth; o.kfs.forEach(k => { delete k.slide; delete k.via; delete k.lift; }); }
      this.planSlides(panels); this.planPegs(panels, boxes);
    }
    if (this.split) this.planWays(panels);
    const sizeOf = Object.fromEntries(panels.map(it => [it.p.key, it.size]));
    const shapedOf = Object.fromEntries(panels.map(it => [it.p.key, !!P[it.p.part].shape]));
    // a washer at the same spot as a screw or bolt: the screw head sits on top of it
    const atOf = h => (shapedOf[h.panel] ? h.at : snapToFace(h.at, h.dir, sizeOf[h.panel]));
    const washers = guide.hardware.filter(h => P[h.part].kind === 'washer');
    // one model per part, copied for every piece: the copies share their geometry, so hundreds of screws stay light
    const models = {};
    const modelOf = part => { const t = models[part] ||= makeHardware(P[part].kind, this.M, { len: P[part].len_mm, d: P[part].d_mm }, P[part]); return { group: t.group.clone(true), spinnable: t.spinnable }; };
    // a piece with its own shape lies the way guide.js shapeAxes says (the check reads the same rule), and so does a
    // fitting model (guide.js familyAxes); a cup hinge and its plate turn themselves from where they sit; the round
    // built-in models only need their axis along dir, turned by roll
    const quatOf = h => P[h.part].shape || (isFamily(P[h.part].kind) && !SELF_TURNING.has(P[h.part].kind)) ? shapeQuat(h.dir, h.roll)
      : SELF_TURNING.has(P[h.part].kind) ? fittingQuat(P[h.part].kind, h.dir, atOf(h), sizeOf[h.panel])
      : dirQuat(h.dir).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (h.roll * PI) / 180));
    // a cup hinge's arm lies on its mounting plate: the arm (with its housing) moves sideways to the plate, so a door that
    // covers the side panel's edge gets an arm straight out of the cup, and a door set inside the cabinet a cranked one.
    // Found in the finished piece: the plate in front of the hinge's arm, level with it.
    const finalOf = Object.fromEntries(panels.map(it => [it.p.key, new THREE.Matrix4().compose(new THREE.Vector3(...it.p.pos), it.Q, ONE)]));
    const pieceM = h => new THREE.Matrix4().compose(new THREE.Vector3(...atOf(h)), quatOf(h), ONE).premultiply(finalOf[h.panel]);
    const plates = guide.hardware.filter(h => P[h.part].kind === 'hinge_plate' && finalOf[h.panel]);
    const armShift = {};
    for (const h of guide.hardware) {
      if (P[h.part].kind !== 'hinge' || !finalOf[h.panel]) continue;
      const inv = pieceM(h).invert();
      let best = null;
      for (const p of plates) {
        const l = new THREE.Vector3().setFromMatrixPosition(pieceM(p)).applyMatrix4(inv); // the plate in the hinge's own axes
        if (l.x > 15 && l.x < 70 && Math.abs(l.y) < 25 && l.z < 0 && l.z > -45 && (!best || Math.abs(l.y) < Math.abs(best.y))) best = l;
      }
      // the model is drawn with the plate's face 24.5 mm to the side of the cup centre
      if (best) armShift[h.key] = Math.min(20, Math.max(-8, best.z + 24.5));
    }
    const withArm = h => () => {
      const m = modelOf(h.part), dz = armShift[h.key];
      if (dz) m.group.traverse(o => { if (o.userData.role === 'arm') o.position.z = dz; });
      return m;
    };
    // fittings with a form of their own (catches, hinge plates, runners, brackets): a screw that holds one goes through
    // its hole, so its head sits on the fitting, not on the board under it, where the fitting would hide it
    const fittings = guide.hardware.filter(h => P[h.part].shape || P[h.part].kind === 'bracket' || isFamily(P[h.part].kind)).map(h => {
      const g = modelOf(h.part).group; g.position.set(...atOf(h)); g.quaternion.copy(quatOf(h)); g.updateMatrixWorld(true);
      return { h, g, at: atOf(h) };
    });
    const ray = new THREE.Raycaster();
    // the height of a fitting's surface above the board along a line through p (null: the line misses it)
    const heightAt = (g, p, out) => {
      ray.set(p.clone().addScaledVector(out, 200), out.clone().negate());
      const hit = ray.intersectObject(g, true).find(x => x.object.isMesh);
      return hit && hit.distance < 200 && 200 - hit.distance < 80 ? 200 - hit.distance : null;
    };
    // where a screw's head sits on a fitting, along the screw's line through p: on top of the material that rests on the
    // board there (a mounting plate, a hinge's flange), and on what lies on that without a gap, never on a part that
    // stands off it (the wheels of a castor above its plate's holes, a handle's grip). null: nothing rests on the board here.
    // Faces are told apart by their own normals (rays from both sides), so it works whichever sides the materials draw.
    const stackAt = (g, p, out) => {
      const seen = new Set(), ev = [];
      for (const [from, dir] of [[p.clone().addScaledVector(out, 200), out.clone().negate()], [p.clone().addScaledVector(out, -1), out]]) {
        ray.set(from, dir);
        for (const x of ray.intersectObject(g, true)) {
          if (!x.object.isMesh || !x.face) continue;
          const y = x.point.clone().sub(p).dot(out), up = x.face.normal.clone().transformDirection(x.object.matrixWorld).dot(out) > 0;
          const id = `${x.object.id}|${up}|${y.toFixed(2)}`;
          if (y < -30 || y > 150 || seen.has(id)) continue;
          seen.add(id); ev.push({ y, d: up ? -1 : 1 }); // a face looking out ends a solid, one looking at the board starts one
        }
      }
      ev.sort((a, b) => a.y - b.y || a.d - b.d);
      let depth = 0;
      for (let i = 0; i < ev.length; i++) {
        const e = ev[i];
        if (depth === 0 && e.d > 0 && e.y > 3) return null; // the first solid above the board stands off it
        depth = Math.max(0, depth + e.d);
        if (depth > 0 || e.y < 0.5) continue; // still inside, or a solid that ends in the board (a hinge cup)
        const next = ev[i + 1];
        if (!next || next.d < 0 || next.y - e.y > 1) return e.y; // nothing lies on it without a gap
      }
      return null;
    };
    // how far the screw head is lifted, and which fitting it holds (it goes in with that fitting in a sub-step).
    // A screw goes through the fitting's own hole, and a fitting drawn with its holes has nothing resting on the board on
    // the screw's line: then the head sits on the rim around the hole (the lowest stack found a few mm out from the line)
    // Only a fitting already there when the screw goes in (an earlier step, or its own): a foot fitted in step 10 next to
    // a joining screw driven in step 9 does not lift that screw out of its hole.
    const onFitting = (h, at) => {
      const out = dirVec(h.dir), P0 = new THREE.Vector3(...at);
      const u = Math.abs(out.x) > 0.5 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0), w = out.clone().cross(u);
      let lift = 0, key = null;
      for (const f of fittings) {
        if (f.h === h || f.h.panel !== h.panel || f.h.dir !== h.dir || f.h.step > h.step || Math.hypot(...f.at.map((v, i) => v - at[i])) > 400) continue;
        let top = stackAt(f.g, P0, out);
        for (let r = 4; top == null && r <= 7; r += 3) {
          const rim = [];
          for (let a = 0; a < 8; a++) {
            const t = (a * PI) / 4, y = stackAt(f.g, P0.clone().addScaledVector(u, r * Math.cos(t)).addScaledVector(w, r * Math.sin(t)), out);
            if (y != null) rim.push(y);
          }
          if (rim.length >= 3) top = Math.min(...rim);
        }
        if (top != null && top > lift) { lift = top; key = f.h.key; }
      }
      // a screw put in from the other side of the board (a handle screwed on from inside the door): it holds the fitting
      // its tip reaches, and its head stays on its own face
      if (!key) {
        const ax = 'xyz'.indexOf(h.dir[1]), thick = sizeOf[h.panel]?.[ax], len = P[h.part].len_mm;
        if (thick && !(len && len < thick)) {
          const far = P0.clone().addScaledVector(out, -thick), back = out.clone().negate(), opp = (h.dir[0] === '+' ? '-' : '+') + h.dir[1];
          const f = fittings.find(f => f.h.panel === h.panel && f.h.dir === opp && f.h.step <= h.step && Math.hypot(...f.at.map((v, i) => v - at[i])) < 400 && heightAt(f.g, far, back) != null);
          if (f) key = f.h.key;
        }
      }
      return { lift, key };
    };
    const washerOf = {}, onOf = {};
    const spotOf = h => x => x.panel === h.panel && x.dir === h.dir && Math.hypot(...atOf(x).map((v, i) => v - atOf(h)[i])) < 3;
    const fitOf = Object.fromEntries(guide.hardware.filter(h => ['screw', 'bolt', 'allen_bolt', 'nail'].includes(P[h.part].kind) && !P[h.part].shape)
      .map(h => [h.key, onFitting(h, atOf(h))]));
    // a joining screw driven through its board into another board's edge sits in a countersink, its head flush with the
    // face, as manuals draw it (LINE 2L's B2: "flush, not standing out"); not one that holds a fitting or has a washer.
    // 0.5 mm stays out, so the head shows on the face, which has no hole drawn for it
    const sunk = new Set(guide.hardware.filter(h => ['screw', 'allen_bolt'].includes(P[h.part].kind) && fitOf[h.key] && !fitOf[h.key].key
      && !washers.some(spotOf(h)) && intoEdge(h, P, guide.panels)).map(h => h.key));
    const sink = h => (sunk.has(h.key) ? headHeight(P[h.part]) - 0.5 : 0);
    for (const h of guide.hardware) {
      const part = P[h.part], kind = part.kind, at = atOf(h);
      const Q = quatOf(h);
      const Pp = new THREE.Vector3(...at);
      const sameSpot = spotOf(h);
      if (['screw', 'bolt', 'allen_bolt', 'cap'].includes(kind)) {
        const w = washers.find(sameSpot);
        if (w) { Pp.add(dirVec(h.dir).multiplyScalar(washerThick(P[w.part].d_mm || 12))); if (kind !== 'cap') washerOf[w.key] ??= h.key; }
      }
      if (fitOf[h.key]) { const f = fitOf[h.key]; Pp.addScaledVector(dirVec(h.dir), f.lift - sink(h)); onOf[h.key] = f.key; }
      if (kind === 'cap') {
        // a cover cap sits on the head of the bolt or screw in the same hole, not inside it
        const b = guide.hardware.find(x => x !== h && ['screw', 'bolt', 'allen_bolt'].includes(P[x.part].kind) && sameSpot(x));
        if (b) Pp.add(dirVec(h.dir).multiplyScalar(headHeight(P[b.part]) - sink(b)));
      }
      if (kind === 'foot' && !part.shape && finalOf[h.panel]) {
        // an adjustable foot is screwed out until it stands on the floor, as far as its thread allows
        const M = pieceM(h), down = dirVec(h.dir).transformDirection(finalOf[h.panel]).y < -0.99;
        const gap = new THREE.Vector3().setFromMatrixPosition(M).y - FOOT_PAD;
        if (down && gap > 0 && gap <= 0.75 * (part.len_mm || 20)) Pp.addScaledVector(dirVec(h.dir), gap);
      }
      const from = Pp.clone().add(dirVec(h.dir).multiplyScalar(kind === 'nail' ? 45 : 65 + (part.len_mm || 0) * 0.6));
      const o = this.addObj({ key: h.key, part: h.part, kind, parent: h.panel, build: withArm(h), matKey: `${h.part}|${h.step}`,
        kfs: [{ s: h.step, P: Pp, Q, fromP: from }], turnStep: h.turn_step });
      o.outDir = dirVec(h.dir); o.dir = h.dir; o.on = onOf[h.key] || null;
      // the way in, as a manual draws it: from the hole straight out, past where the piece starts its move
      if (PATH_KINDS.has(kind) && !part.shape) o.path = [new THREE.Vector3(...at), from.clone().add(dirVec(h.dir).multiplyScalar(30))];
    }
    for (const [w, k] of Object.entries(washerOf)) this.byKey[w].on = k;
    // a traced hinge's leaf turns on its own (planLeaves): its meshes go into a group of their own inside the piece
    this.leaves = this.planLeaves(finalOf, atOf, pieceM, modelOf);
    for (const L of this.leaves) { L.o = this.byKey[L.h.key]; L.pivot = leafPivot(L.o.inner, L.prims); }
    // printed distances ("37 mm" from the front edge): a dimension line on the board, drawn in the step the piece goes in
    this.dims = [];
    for (const h of guide.hardware) {
      if (!h.measure || shapedOf[h.panel]) continue;
      const size = sizeOf[h.panel], dAx = 'xyz'.indexOf(h.dir[1]), out = dirVec(h.dir);
      const at = new THREE.Vector3(...atOf(h)).addScaledVector(out, 0.5);
      const fit = fittings.find(f => f.h === h), box = fit && new THREE.Box3().setFromObject(fit.g);
      for (const m of h.measure) {
        const i = 'xyz'.indexOf(m.edge[1]), k = 3 - i - dAx;
        const edge = at.clone(); edge.setComponent(i, (m.edge[0] === '+' ? 1 : -1) * size[i] / 2);
        // the line runs beside the piece, not under it: past the fitting's side, on the side of the board with more room
        const c = at.getComponent(k), half = size[k] / 2, side = half - c >= c + half ? 1 : -1;
        const clear = box ? (side > 0 ? box.max.getComponent(k) - c : c - box.min.getComponent(k)) : 3;
        const off = Math.max(0, Math.min(clear + 14, side > 0 ? half - c - 2 : c + half - 2));
        const shift = new THREE.Vector3().setComponent(k, side * off);
        this.dims.push({ step: h.step, key: h.key, panel: h.panel, mm: m.mm, at, a: edge.clone().add(shift), b: at.clone().add(shift), out });
      }
    }
    // wall for the "fix to wall" step
    if (guide.scene.wall_step) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(fb.max.x - fb.min.x + 1200, Math.max(1600, fb.max.y + 600)),
        new THREE.MeshStandardMaterial({ color: '#D9DCD5', roughness: 1, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
      wall.receiveShadow = true; wall.position.set((fb.min.x + fb.max.x) / 2, Math.max(1600, fb.max.y + 600) / 2, fb.min.z - 6);
      this.root.add(wall); this.wall = wall;
    } else this.wall = null;
    // a turn arrow on the first part that turns in each step
    const turnSteps = {};
    this.objs.forEach(o => { if (o.turnStep && !turnSteps[o.turnStep]) turnSteps[o.turnStep] = o; });
    this.turnArrows = Object.entries(turnSteps).map(([s, o]) => { const a = makeTurnArrow(this.M); o.group.add(a); return { s: +s, a, o }; });
    this.planSwings(panels, finalOf, atOf);
    this.setFinish(finish);

    this.planSteps();
    this.setStep(0, true);
  }

  /** Draw the boards in a finish (null = as without one). Any time: the step, the camera and the animation carry on. */
  setFinish(finish) {
    this.finish = finish || null;
    const seeThrough = this.faded?.list; this.setFade(NONE); // dress the boards themselves, not their see-through stand-in
    this.objs.forEach((o, i) => {
      if (o.kind !== PANEL || o.context) return;
      const look = lookFor(this.guide, o.part, this.finish);
      if (!look && !o.inner.userData.dressed) return;
      dress(o.inner, this.guide.parts[o.part], look, this.M, i);
      o.mats = []; // the materials that glow while the part is new, as in addObj
      o.inner.traverse(m => { if (m.isMesh && m.userData.plain !== this.M.hole) [].concat(m.material).forEach(x => x.emissive && !o.mats.includes(x) && o.mats.push(x)); });
    });
    if (seeThrough) this.setFade(seeThrough);
  }

  /** Where board o comes in the order of step s when its boards go on one at a time (planOrder); 0 for all without it. */
  orderOf(o, s) { return this.order[s]?.get(o.key) ?? 0; }

  /** The order in which the boards of each step go on, one at a time (../order.js): turned groups first, then the boards
   *  as they fit, then fittings drawn as boards. Fills this.order = {step: Map(board key -> number)} and this.pieces
   *  (the same, to the number of the piece it belongs to). Returns whether any step has several. */
  planOrder(panels) {
    const P = this.guide.parts, M = new THREE.Matrix4(), boards = panels.map(it => this.byKey[it.p.key]);
    this.order = {}; this.pieces = {};
    const box = (o, k) => { const b = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(...o.size)).applyMatrix4(M.compose(k.P, k.Q, ONE)); return { key: o.key, min: b.min.toArray(), max: b.max.toArray() }; };
    for (let s = 1; s <= this.N; s++) {
      const step = this.guide.steps[s - 1], kf = o => o.kfs.find((k, i) => i > 0 && k.s === s);
      const moving = boards.filter(kf);
      if (moving.length < 2) continue;
      const order = new Map(), piece = new Map(); let n = 0;
      const rigid = moving.filter(o => kf(o).rigid), gs = [...new Set(rigid.map(o => kf(o).rigid.key))];
      gs.forEach(g => { rigid.filter(o => kf(o).rigid.key === g).forEach(o => order.set(o.key, n)); n++; });
      const out = moving.filter(o => !order.has(o.key) && P[o.part].in_box === false); out.forEach(o => order.set(o.key, n)); n++;
      const rest = moving.filter(o => !order.has(o.key)), fits = rest.filter(o => P[o.part].fitting), plain = rest.filter(o => !P[o.part].fitting);
      // the manual's order: as its text names them, then as the parts list has them, then as the guide has them
      const named = o => { const m = String(step.text || '').match(new RegExp(`(?<![\\w-])${o.part.replace(/[^\w]/g, '\\$&')}(?![\\w-])`)); return m ? m.index : 1e6; };
      const listed = o => { const i = step.need.findIndex(([id]) => id === o.part); return i < 0 ? 999 : i; };
      const said = plain.map((o, i) => ({ o, i, a: named(o), b: listed(o) })).sort((x, y) => x.a - y.a || x.b - y.b || x.i - y.i).map(x => x.o);
      const still = boards.filter(o => !rest.includes(o)).map(o => {
        const i = o.kfs.reduce((a, k, j) => (k.s < s || order.has(o.key) && k.s === s ? j : a), -1);
        return i >= (P[o.part].in_box === false ? 0 : 1) ? box(o, o.kfs[i]) : null;
      }).filter(Boolean);
      // the way each board leaves the pegs that join it to another one, in the pose it has now
      const pegs = o => this.guide.hardware.flatMap(h => {
        const to = h.step <= s && this.pegOf(h);
        if (!to || (h.panel !== o.key && to !== o.key)) return [];
        const other = h.panel === o.key ? to : h.panel, a = kf(o), b = this.byKey[other].kfs.filter(k => k.s <= s).pop();
        if (!b || (b.gk || '') !== (a.gk || '')) return [];
        const host = this.byKey[h.panel], k = host.kfs.filter(k => k.s <= s).pop();
        const v = dirVec(h.dir).applyQuaternion(k.Q).multiplyScalar(h.panel === o.key ? -1 : 1).toArray(), i = v.map(Math.abs).indexOf(Math.max(...v.map(Math.abs)));
        return [{ to: other, out: [i, Math.sign(v[i])] }];
      });
      orderBoards(said.map(o => ({ ...box(o, kf(o)), pegs: pegs(o) })), still).forEach((ks, p) => ks.forEach(k => { order.set(k, n++); piece.set(k, p); }));
      fits.forEach(o => order.set(o.key, n++));
      this.order[s] = order; this.pieces[s] = piece;
    }
    return Object.keys(this.order).length > 0;
  }

  /** The way in. A board, or a group moving as one (a drawer), whose straight path to where it goes in a step (its
   *  final place, a working position, or back to its place from one) would pass through boards that stand still in
   *  that step slides in through a free side instead: it travels to a spot just outside, then goes straight in. The
   *  front of the piece is tried first, then its top, back and sides (turned with the pose it goes into): a drawer or a
   *  shelf comes in from the front, a back panel from behind, a top from above. Every move is looked at, not only the
   *  last one: a drawer put in at step 8 of a cabinet turned over at step 10 is the same drawer. Sets kf.slide on the
   *  keyframes that need it, and plans the trip to that spot round or over the boards in the way (clearTrip). */
  planSlides(panels) {
    const P = this.guide.parts, finalQ = Object.fromEntries(panels.map(it => [it.p.key, it.Q]));
    const M = new THREE.Matrix4();
    const boxIn = (o, k) => new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(...o.size)).applyMatrix4(M.compose(k.P, k.Q, ONE));
    const at = (o, s) => { let i = -1; o.kfs.forEach((f, j) => { if (f.s <= s) i = j; }); return i; };
    // flush faces touch: shrink every box a little (never below 1 mm thick), so only real overlaps count
    const shrink = (b, mm) => { const c = b.clone(), z = b.getSize(new THREE.Vector3());
      ['x', 'y', 'z'].forEach(a => { const d = Math.min(mm, Math.max(0, z[a] / 2 - 0.5)); c.min[a] += d; c.max[a] -= d; }); return c; };
    const loose = new Set(panels.filter(it => P[it.p.part].in_box === false).map(it => it.p.key));
    const boards = panels.map(it => this.byKey[it.p.key]);
    const units = new Map();
    // the moves into a place: into the finished piece, or into a working position from the floor. Not a built piece
    // turned from one pose to another (that turns as one, clear of the floor), nor furniture from another box (it
    // has its own way in)
    for (const o of boards) if (!loose.has(o.key)) o.kfs.forEach((k, i) => {
      if (i < 1 || k.s < 1 || (k.gk && i > 1)) return;
      const id = k.rigid ? `group ${k.rigid.key} ${k.s}` : `${o.key} ${k.s}`;
      if (!units.has(id)) units.set(id, { s: k.s, rigid: k.rigid, members: [] });
      units.get(id).members.push({ o, k, prev: o.kfs[i - 1] });
    });
    const hits = (mine, walls, off) => mine.some(b => { const m = b.clone().translate(off); return walls.some(w => w.intersectsBox(m)); });
    for (const u of units.values()) {
      const keys = new Set(u.members.map(m => m.o.key));
      const mine = u.members.map(m => shrink(boxIn(m.o, m.k), 1));
      // boards that stand still in this step, where they are (placed, in a working position or beside the build; not
      // still on the floor); one the unit overlaps where it ends is a drawing overlap, not a wall
      const mineAt = this.orderOf(u.members[0].o, u.s);
      const still = boards.filter(o => !keys.has(o.key)).map(o => {
        const i = at(o, u.s), j = i >= 0 && o.kfs[i].s === u.s && this.order[u.s];
        // boards of the same step, one at a time: those before it are in place, those after it where they were
        return { o, i, on: j ? this.orderOf(o, u.s) < mineAt : i >= 0 && o.kfs[i].s < u.s, was: j ? i - 1 : -1 };
      }).map(x => (x.on || x.was < 1 ? x : { ...x, i: x.was, on: true })).filter(({ o, i, on }) => on && i >= (loose.has(o.key) ? 0 : 1));
      const walls = still.map(({ o, i }) => shrink(boxIn(o, o.kfs[i]), 2)).filter(w => !mine.some(b => b.intersectsBox(w)));
      // a back panel or a drawer bottom in grooves slides in along its own plane, whether or not another way is open
      const plain = o => { const b = boxIn(o, o.kfs[at(o, u.s)]); return { min: b.min.toArray(), max: b.max.toArray() }; };
      const groove = this.split && !u.rigid ? grooved(plain(u.members[0].o), still.map(({ o, i }) => { const b = boxIn(o, o.kfs[i]); return { min: b.min.toArray(), max: b.max.toArray() }; })) : -1;
      if (!walls.length && groove < 0) continue;
      // the straight way as it is drawn (the turn on the way is left out): through anything?
      const m0 = u.members[0];
      const from = u.rigid ? u.rigid.XA : m0.prev.P, to = u.rigid ? u.rigid.XB : m0.k.P;
      const lift = u.rigid ? Math.max(m0.o.arc, u.rigid.lift) : m0.o.arc;
      const thin = Math.max(2, Math.min(...mine.map(b => Math.min(...b.getSize(new THREE.Vector3()).toArray()))));
      const n = Math.min(400, Math.ceil((from.distanceTo(to) + 2 * lift) / thin));
      const off = t => new THREE.Vector3().lerpVectors(from, to, t).sub(to).add(new THREE.Vector3(0, Math.sin(t * PI) * lift, 0));
      let blocked = false;
      for (let i = 1; i < n && !blocked; i++) blocked = hits(mine, walls, off(i / n));
      if (!blocked && groove < 0) continue;
      // the piece's front, top, back and sides, as they lie in the pose the unit goes into; never up from below or
      // from under the floor (a piece lying on its back gets no back panel pushed up into it)
      const turn = m0.k.Q.clone().multiply(finalQ[m0.o.key].clone().invert());
      const SIDES = ['+z', '+y', '-z', '+x', '-x'].map(d => dirVec(d).applyQuaternion(turn)).filter(d => d.y > -0.5 && (groove < 0 || Math.abs(d.getComponent(groove)) < 0.5));
      const all = mine.reduce((a, b) => a.union(b), new THREE.Box3()), size = all.getSize(new THREE.Vector3());
      // how far out: past the boards it lies between (a rod low in a cabinet comes out past the cabinet's front edge,
      // not only its own thickness), else, when that way is closed, its own size; plus a hand's width
      const span = (b, d) => ['x', 'y', 'z'].reduce(([lo, hi], a) => { const p = d[a] * b.min[a], q = d[a] * b.max[a]; return [lo + Math.min(p, q), hi + Math.max(p, q)]; }, [0, 0]);
      const around = walls.filter(w => w.intersectsBox(all.clone().expandByScalar(50)));
      const own = d => Math.abs(d.dot(size)) + 60;
      const past = d => Math.max(own(d), ...around.map(w => span(w, d)[1] - span(all, d)[0] + 60));
      const free = (d, R) => { if (all.min.y + Math.min(0, d.y) * R < -1) return false;
        for (let x = thin; x <= R; x += thin) if (hits(mine, walls, d.clone().multiplyScalar(x))) return false; return true; };
      // of the free sides, the first in order (front, top, back, sides) unless another is much the shorter way in:
      // a back panel from behind, a top from above, though the front is open
      let out = null;
      for (const reach of [past, own]) {
        const open = SIDES.filter(d => free(d, reach(d)));
        if (!open.length) continue;
        const best = Math.min(...open.map(reach)), d = open.find(d => reach(d) <= best * 1.5 + 30);
        out = d.clone().multiplyScalar(reach(d));
        break;
      }
      if (!out) continue; // no free side: the parts overlap in the guide itself, which the automatic check reports
      for (const m of u.members) m.k.slide = (u.rigid ? u.rigid.XB : m.k.P).clone().add(out);
      // and the trip to that spot, round or over the piece if need be (a drawer waiting beside the cabinet)
      this.clearTrip(u.members, u.rigid, still.map(({ o, i }) => shrink(boxIn(o, o.kfs[i]), 2)));
    }
  }

  /** The way a unit travels to the spot outside its place (kf.slide), before it goes straight in: a line with an arc
   *  over it. When that line passes through a board already there (a drawer built beside the cabinet cuts its front
   *  corner, a back panel from the front of the piece goes to its back), the trip comes in to the spot from further
   *  out and round to one side, as a person carries it round (kf.via, the control point of a curve that ends moving
   *  along the way in), or goes over them (a higher arc, kf.lift): the shortest detour that clears them all; left as
   *  it was if none does. Walls it starts in are left out. members: [{o, k (keyframe with slide), prev}], rigid:
   *  k.rigid of a group moving as one, walls: [Box3] */
  clearTrip(members, rigid, walls) {
    const m0 = members[0], lift0 = rigid ? Math.max(m0.o.arc, rigid.lift) : m0.o.arc;
    const turn = new THREE.Quaternion(), part = new THREE.Quaternion(), M = new THREE.Matrix4();
    const boxAt = (m, q, via, L) => {
      const Q = m.prev.Q.clone().slerp(m.k.Q, q);
      let P;
      if (rigid) {
        turn.copy(m.k.Q).multiply(m.prev.Q.clone().invert()); part.identity().slerp(turn, q);
        P = m.prev.P.clone().sub(rigid.XA).applyQuaternion(part).add(tripTo(new THREE.Vector3(), rigid.XA, m.k.slide, via, q));
      } else P = tripTo(new THREE.Vector3(), m.prev.P, m.k.slide, via, q);
      P.y += Math.sin(q * PI) * L;
      const b = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(...m.o.size)).applyMatrix4(M.compose(P, Q, ONE));
      return b.expandByScalar(-1);
    };
    members.forEach(m => { delete m.k.lift; delete m.k.via; }); // planned again (planPegs after planSlides): from the plain trip
    const ends = [...members.map(m => boxAt(m, 0, null, 0)), ...members.map(m => boxAt(m, 1, null, 0))];
    const ws = walls.filter(w => !ends.some(b => b.intersectsBox(w)));
    if (!ws.length) return;
    // the space it sweeps between two points of the way, so a thin board is never stepped over on a steep stretch
    const N = 80;
    const clear = (via, L) => {
      let last = members.map(m => boxAt(m, 0, via, L));
      for (let i = 1; i <= N; i++) {
        const now = members.map(m => boxAt(m, i / N, via, L));
        if (now.some((b, j) => { const sw = b.clone().union(last[j]); return ws.some(w => w.intersectsBox(sw)); })) return false;
        last = now;
      }
      return true;
    };
    const S = m0.k.slide, out = S.clone().sub(rigid ? rigid.XB : m0.k.P).normalize();
    // sideways: across the way from where it starts, on the floor's plane
    const way = S.clone().sub(rigid ? rigid.XA : m0.prev.P).setY(0);
    const side = way.lengthSq() > 1 ? new THREE.Vector3(way.z, 0, -way.x).normalize() : new THREE.Vector3(out.z, 0, -out.x).normalize();
    const tries = [];
    for (const D of [0, 100, 200, 300, 500, 800, 1200]) for (const W of [0, 200, -200, 400, -400, 700, -700, 1000, -1000, 1400, -1400])
      for (const up of [0, 100, 200, 300, 500, 800, 1200, 1600]) tries.push([D, W, up]);
    // the shortest detour; out in front before round the side, round before over the top
    const cost = ([D, W, up]) => D + Math.abs(W) + up;
    tries.sort((a, b) => cost(a) - cost(b) || b[0] - a[0] || Math.abs(a[1]) - Math.abs(b[1]));
    for (const [D, W, up] of tries) {
      const via = D || W ? S.clone().addScaledVector(out, D).addScaledVector(side, W) : null;
      if (!clear(via, lift0 + up)) continue;
      for (const m of members) { if (via) m.k.via = via; if (up) m.k.lift = lift0 + up; }
      return;
    }
  }

  /** In sub-steps: every way in is measured as it is drawn, turn included, against the boards already there, and mended
   *  where it cuts through one (trips.js). Shaped parts are left out: they do not fill their box. */
  planWays(panels) {
    const P = this.guide.parts, boards = panels.filter(it => P[it.p.part].in_box !== false && !P[it.p.part].shape).map(it => this.byKey[it.p.key]);
    const finalQ = Object.fromEntries(panels.map(it => [it.p.key, it.Q]));
    for (let s = 1; s <= this.N; s++) {
      const units = new Map();
      for (const o of boards) o.kfs.forEach((k, i) => {
        if (i < 1 || k.s !== s) return;
        const id = k.rigid ? `group ${k.rigid.key}` : o.key;
        if (!units.has(id)) units.set(id, []);
        units.get(id).push({ o, k, prev: o.kfs[i - 1], size: o.size, arc: o.arc });
      });
      for (const members of units.values()) {
        const mine = new Set(members.map(m => m.o)), at = this.orderOf(members[0].o, s);
        const walls = boards.filter(o => !mine.has(o)).map(o => {
          const i = o.kfs.findLastIndex(k => k.s < s || (k.s === s && this.orderOf(o, s) < at));
          return i > 0 ? wallBox(o.kfs[i], o.size) : null;
        }).filter(Boolean);
        if (!walls.length) continue;
        // from above first (nothing is in the way there), then the piece's own front, top, back and sides
        const turn = members[0].k.Q.clone().multiply(finalQ[members[0].o.key].clone().invert());
        const sides = [new THREE.Vector3(0, 1, 0), ...['+z', '+y', '-z', '+x', '-x', '-y'].map(d => dirVec(d).applyQuaternion(turn)).filter(d => Math.abs(d.y) < 0.5), new THREE.Vector3(0, -1, 0)];
        clearWay(members, walls, sides);
      }
    }
  }

  /** A hinge drawn as a traced shape joins two boards: its leaf (the plate another board's screws go through, such as a
   *  door plate) turns about the hinge's pin. Until those screws go in, the leaf lies open flat, as a manual draws a loose
   *  hinge; from then on it moves with that board, so a door that stands open (planSwings) takes it along.
   *  The leaf: the meshes the other board's screws go through, and what hangs on them beyond the pin. The pin: a
   *  cylinder of the shape next to the leaf, along the leaf's face. Without a pin the leaf only follows its board.
   *  All in the piece's own axes (+x out of its board). Returns [{h, other, A (the step its screws go in), screws,
   *  prims, pin: {a, c} | null, flat: {q, p} | null, M (the piece in the finished piece), D (the other board there)}]. */
  planLeaves(finalOf, atOf, pieceM, modelOf) {
    const P = this.guide.parts, HW = this.guide.hardware, out = [], ray = new THREE.Raycaster();
    const FIX = new Set(['screw', 'bolt', 'allen_bolt', 'nail']), X = new THREE.Vector3(1, 0, 0);
    const vol = b => { const s = b.getSize(new THREE.Vector3()); return s.x * s.y * s.z; };
    for (const h of HW) {
      const part = P[h.part];
      if (!part.shape || !finalOf[h.panel] || !(part.kind === 'hinge' || HINGE.test(part.name || ''))) continue;
      const g = modelOf(h.part).group; g.updateMatrixWorld(true);
      const meshes = []; g.traverse(m => { if (m.isMesh && m.userData.prim != null) meshes.push(m); });
      const boxOf = new Map(meshes.map(m => [m, new THREE.Box3().setFromObject(m)]));
      const toModel = pieceM(h).invert();
      // the meshes a screw goes through: on its line, or around it (a screw in a hole passes the plate's rim)
      const onLine = (p, d) => {
        const u = new THREE.Vector3(Math.abs(d.x) < 0.9 ? 1 : 0, Math.abs(d.x) < 0.9 ? 0 : 1, 0).cross(d).normalize(), w = d.clone().cross(u), found = new Set();
        for (const r of [0, 4, 7]) {
          const count = new Map();
          for (let i = 0; i < (r ? 8 : 1); i++) {
            const t = (i * PI) / 4;
            ray.set(p.clone().addScaledVector(u, r * Math.cos(t)).addScaledVector(w, r * Math.sin(t)).addScaledVector(d, 30), d.clone().negate()); ray.far = 35;
            new Set(ray.intersectObjects(meshes, false).map(x => x.object)).forEach(m => count.set(m, (count.get(m) || 0) + 1));
          }
          count.forEach((n, m) => { if (!r || n >= 3) found.add(m); });
        }
        return found;
      };
      const byPanel = new Map();
      for (const s of HW) {
        if (!FIX.has(P[s.part].kind) || s.panel === h.panel || !finalOf[s.panel] || !this.byKey[s.panel]) continue;
        const M = toModel.clone().multiply(finalOf[s.panel]), p = new THREE.Vector3(...atOf(s)).applyMatrix4(M);
        if (p.length() > 250) continue;
        const ms = onLine(p, dirVec(s.dir).transformDirection(M));
        if (!ms.size) continue;
        if (!byPanel.has(s.panel)) byPanel.set(s.panel, { screws: [], ms: new Set() });
        byPanel.get(s.panel).screws.push(s); ms.forEach(m => byPanel.get(s.panel).ms.add(m));
      }
      if (!byPanel.size) continue;
      // what rests on the piece's own board stays with it
      const base = new Set(meshes.filter(m => boxOf.get(m).min.x <= 0.5));
      const [other, e] = [...byPanel].sort((a, b) => b[1].screws.length - a[1].screws.length)[0];
      const leaf = new Set([...e.ms].filter(m => !base.has(m)));
      if (!leaf.size) continue;
      const main = [...leaf].sort((a, b) => vol(boxOf.get(b)) - vol(boxOf.get(a)))[0];
      main.geometry.computeBoundingBox();
      const gs = main.geometry.boundingBox.getSize(new THREE.Vector3()).toArray();
      const n = new THREE.Vector3().setComponent(gs.indexOf(Math.min(...gs)), 1).transformDirection(main.matrixWorld); // the leaf's face
      const box = () => [...leaf].reduce((b, m) => b.union(boxOf.get(m)), new THREE.Box3());
      let pin = null;
      for (const m of meshes) {
        if (leaf.has(m) || base.has(m) || part.shape[m.userData.prim]?.type !== 'cyl') continue;
        const a = new THREE.Vector3(0, 1, 0).transformDirection(m.matrixWorld), c = new THREE.Vector3().setFromMatrixPosition(m.matrixWorld);
        const dist = box().distanceToPoint(c);
        if (Math.abs(a.dot(n)) < 0.35 && dist <= 20 && (!pin || dist < pin.dist)) pin = { m, a, c, dist };
      }
      let flat = null;
      if (pin) {
        // what hangs on the leaf beyond the pin turns with it
        const u = box().getCenter(new THREE.Vector3()).sub(pin.c); u.addScaledVector(pin.a, -u.dot(pin.a)).normalize();
        for (let grew = true; grew;) {
          grew = false;
          for (const m of meshes) {
            if (leaf.has(m) || base.has(m) || m === pin.m || boxOf.get(m).getCenter(new THREE.Vector3()).sub(pin.c).dot(u) <= 0) continue;
            if ([...leaf].some(l => boxOf.get(l).clone().expandByScalar(1.5).intersectsBox(boxOf.get(m)))) { leaf.add(m); grew = true; }
          }
        }
        // open flat: turned about the pin until its face lies along the board, on the board, and reaching away from the rest
        if (Math.abs(pin.a.x) < 0.5) {
          const bc = meshes.filter(m => !leaf.has(m)).reduce((b, m) => b.union(boxOf.get(m)), new THREE.Box3()).getCenter(new THREE.Vector3());
          const flat2 = n.clone().addScaledVector(pin.a, -n.dot(pin.a));
          let best = null;
          for (const t of [X, X.clone().negate()]) {
            const tt = t.clone().addScaledVector(pin.a, -t.dot(pin.a));
            const q = new THREE.Quaternion().setFromAxisAngle(pin.a, Math.atan2(pin.a.dot(flat2.clone().cross(tt)), flat2.dot(tt)));
            const p = pin.c.clone().sub(pin.c.clone().applyQuaternion(q)), M = new THREE.Matrix4().compose(p, q, ONE);
            const b = [...leaf].reduce((acc, m) => acc.union(boxOf.get(m).clone().applyMatrix4(M)), new THREE.Box3()), c = b.getCenter(new THREE.Vector3());
            const score = (b.min.x >= -0.5 ? 0 : -1e4 + b.min.x * 100) + Math.hypot(c.y - bc.y, c.z - bc.z);
            if (!best || score > best.score) best = { score, q, p };
          }
          flat = { q: best.q, p: best.p };
        }
      }
      out.push({ h, other, A: Math.min(...e.screws.map(s => s.step)), screws: e.screws.map(s => s.key),
        prims: new Set([...leaf].map(m => m.userData.prim)), pin: pin && { a: pin.a, c: pin.c }, flat, M: pieceM(h), D: finalOf[other] });
    }
    return out;
  }

  /** Where a hinge's leaf is at step s, sub-step j (planLeaves): open flat until the other board's screws go in, then
   *  with that board; it turns while the board (or the first of those screws) comes in. */
  poseLeaf(L, s, j) {
    const o = L.o, other = this.byKey[L.other], board = this.byKey[L.h.panel];
    if (!o.group.visible) return;
    const isNew = x => x.kfs.some(k => k.s === L.A) && x.kfs[0].s <= L.A;
    const movers = [other, ...L.screws.map(k => this.byKey[k])].filter(x => x && isNew(x));
    const jt = movers.length ? Math.min(...movers.map(x => x.sub[L.A] ?? 0)) : 0;
    const flat = L.flat ? _leafA.makeRotationFromQuaternion(L.flat.q).setPosition(L.flat.p) : _leafA.identity();
    if (!other?.group.visible || s < L.A || (s === L.A && j < jt)) { L.pivot.position.setFromMatrixPosition(flat); L.pivot.quaternion.setFromRotationMatrix(flat); return; }
    // the leaf in the piece's axes: the other board where it ends this step, against the finished piece
    const end = x => { const m = new THREE.Matrix4().compose(x.endP, x.endQ, ONE); return x.endOpen ? m.multiply(new THREE.Matrix4().compose(x.swing.shift, x.swing.R, ONE)) : m; };
    const T = end(board).multiply(new THREE.Matrix4().compose(o.kfs[0].P, o.kfs[0].Q, ONE)).invert()
      .multiply(end(other)).multiply(L.D.clone().invert()).multiply(L.M);
    const pr = s === L.A && j === jt && movers.length ? Math.max(...movers.filter(x => (x.sub[L.A] ?? 0) === jt).map(x => x.prog ?? 1)) : 1;
    // turn about the pin (or the leaf's own middle): the pin's point moves in a straight line, the leaf turns on the way
    const c = L.pin ? L.pin.c : new THREE.Vector3();
    const qa = new THREE.Quaternion().setFromRotationMatrix(flat), qb = new THREE.Quaternion().setFromRotationMatrix(T);
    const ca = c.clone().applyMatrix4(flat), cb = c.clone().applyMatrix4(T);
    L.pivot.quaternion.copy(qa).slerp(qb, pr);
    L.pivot.position.lerpVectors(ca, cb, pr).sub(c.clone().applyQuaternion(L.pivot.quaternion));
  }

  /** A board that goes onto dowels or cam screws comes in along them for the last part of its way, as a person pushes
   *  it on, so the pegs go into its holes (guide.js pegHole). Of two boards a peg joins, the one that comes later moves
   *  along it; in the same step, the one that then comes from above (gravity), else the smaller one, and it comes after
   *  the other (planSub). Both must be in the same pose (in place, or in one working position). The way in is the one
   *  most of its pegs point along; pegs from opposite sides leave the board as it was. Sets kf.slide on the keyframe it
   *  arrives with, unless that straight part would pass through a board already there or go under the floor.
   *  boards: [{key, box (finished piece)}] */
  planPegs(panels, boards) {
    const P = this.guide.parts, byIt = Object.fromEntries(panels.map(it => [it.p.key, it]));
    const box = Object.fromEntries(boards.map(b => [b.key, b.box]));
    const arrival = key => this.byKey[key]?.kfs[1];
    const poseAt = (key, s) => { let k = null; for (const f of this.byKey[key].kfs) if (f.s <= s) k = f; return k; };
    const usable = key => byIt[key] && P[byIt[key].p.part].in_box !== false && arrival(key)?.s >= 1 && !arrival(key).rigid;
    // the turn from the finished piece into the pose a board arrives in (a working position turns the whole piece)
    const inPose = (key, v) => v.clone().applyQuaternion(arrival(key).Q.clone().multiply(byIt[key].Q.clone().invert()));
    const vol = key => byIt[key].size.reduce((a, b) => a * b, 1);
    const goesBefore = (a, b, s) => arrival(a).s === s && this.orderOf(this.byKey[a], s) < this.orderOf(this.byKey[b], s);
    const moves = new Map();
    for (const h of this.guide.hardware) {
      const m = pegHole(h, P, this.guide.panels);
      if (!m || m.panel === h.panel || !usable(h.panel) || !usable(m.panel)) continue;
      const H = h.panel, R = m.panel, a = arrival(H), b = arrival(R), s = Math.max(a.s, b.s);
      if (h.step > s || poseAt(H, s).gk !== poseAt(R, s).gk) continue; // put in after both boards, or in different poses
      const d = dirVec(h.dir).applyQuaternion(byIt[H].Q); // from its own board into the other, finished piece
      // R moving comes from the side the peg points to; H moving brings its peg from behind
      let mover = a.s > b.s ? H : R;
      if (a.s === b.s) { const up = inPose(R, d).y; mover = Math.abs(up) > 0.5 ? (up > 0 ? R : H) : vol(H) < vol(R) ? H : R; }
      // one at a time: the one that comes later
      if (a.s === b.s && this.order[s]) mover = goesBefore(H, R, s) ? R : H;
      if (!moves.has(mover)) moves.set(mover, []);
      moves.get(mover).push({ out: mover === R ? d : d.clone().negate(), reach: pegReach(P[h.part]), onto: mover === R ? H : R, same: a.s === b.s });
    }
    const shrink = (b, mm) => { const c = b.clone(), z = b.getSize(new THREE.Vector3());
      ['x', 'y', 'z'].forEach(a => { const d = Math.min(mm, Math.max(0, z[a] / 2 - 0.5)); c.min[a] += d; c.max[a] -= d; }); return c; };
    for (const [key, outs] of moves) {
      const it = byIt[key], o = this.byKey[key], k = arrival(key);
      const near = v => outs.filter(x => x.out.dot(v) > 0.9).length;
      const dir = outs.map(x => x.out).sort((a, b) => near(b) - near(a))[0];
      if (outs.some(x => x.out.dot(dir) < -0.5)) continue;
      const reach = Math.max(...outs.filter(x => x.out.dot(dir) > 0.9).map(x => x.reach)) + 25;
      const onto = new Set(outs.filter(x => x.same).map(x => x.onto));
      // the straight part, in the finished piece: clear of the boards already there and of those it goes onto
      const mine = shrink(box[key], 1);
      const walls = panels.filter(x => x !== it && arrival(x.p.key) && (arrival(x.p.key).s < k.s || onto.has(x.p.key) || goesBefore(x.p.key, key, k.s)) && poseAt(x.p.key, k.s)?.gk === k.gk)
        .map(x => shrink(box[x.p.key], 2)).filter(w => !mine.intersectsBox(w));
      let free = true;
      for (let x = 2; x <= reach && free; x += 2) { const b = mine.clone().translate(dir.clone().multiplyScalar(x)); free = !walls.some(w => w.intersectsBox(b)); }
      const out = inPose(key, dir);
      const low = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(...it.size)).applyMatrix4(new THREE.Matrix4().compose(k.P, k.Q, ONE)).min.y;
      if (!free || low + out.y * reach < -1) continue;
      if (onto.size) o.onto = onto;
      if (k.slide && k.slide.clone().sub(k.P).normalize().dot(out) > 0.9) continue;
      k.slide = k.P.clone().addScaledVector(out, reach);
      // the trip to that spot: clear of the boards already there, in the pose they have then
      const there = panels.filter(x => x !== it && arrival(x.p.key) && (arrival(x.p.key).s < k.s || onto.has(x.p.key) || goesBefore(x.p.key, key, k.s)));
      this.clearTrip([{ o, k, prev: o.kfs[0] }], null, there.map(x => { const f = onto.has(x.p.key) ? arrival(x.p.key) : poseAt(x.p.key, k.s);
        return shrink(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(...x.size)).applyMatrix4(new THREE.Matrix4().compose(f.P, f.Q, ONE)), 2); }));
    }
    // the order boards come in within a step: a board after the ones it goes onto
    const depth = (key, seen = new Set()) => { const o = this.byKey[key]; if (!o.onto || seen.has(key)) return 0; seen.add(key); return 1 + Math.max(...[...o.onto].map(x => depth(x, seen))); };
    for (const key of moves.keys()) this.byKey[key].ontoDepth = depth(key);
  }

  /** Furniture from another box: drawn light and see-through with its outline, so the parts from this box stand out. */
  /** A door that gets fittings on its inside face once it is hung (the hinge screws into the door, a handle screwed from
   *  behind) stands open in those steps, turned 90° about its hinge edge, as a manual draws it; in the next step it is
   *  shut. A door: a board at the front of the piece, facing forward, with a hinge on it or on a board next to it.
   *  Sets o.swing = {steps, R, shift} (the turn in the door's own axes, about the line of its hinge edge). */
  planSwings(panels, finalOf, atOf) {
    const P = this.guide.parts;
    const hinges = this.guide.hardware.filter(h => finalOf[h.panel] && (P[h.part].kind === 'hinge' || (P[h.part].kind !== 'hinge_plate' && HINGE.test(P[h.part].name || ''))))
      .map(h => ({ h, w: new THREE.Vector3(...atOf(h)).applyMatrix4(finalOf[h.panel]) }));
    if (!hinges.length) return;
    const mid = this.finalBox.getCenter(new THREE.Vector3()), front = this.finalBox.max.z;
    for (const it of panels) {
      const o = this.byKey[it.p.key], half = it.size.map(v => v / 2), t = it.size.indexOf(Math.min(...it.size));
      if (!o || o.context || P[it.p.part].shape) continue;
      const normal = new THREE.Vector3().setComponent(t, 1).applyQuaternion(it.Q);
      if (Math.abs(normal.z) < 0.9 || it.p.pos[2] + half[t] < front - 40) continue;
      const inv = finalOf[it.p.key].clone().invert();
      const near = hinges.map(x => ({ x, l: x.w.clone().applyMatrix4(inv) }))
        .filter(({ x, l }) => x.h.panel === it.p.key || [0, 1, 2].every(i => Math.abs(l.getComponent(i)) < half[i] + 60));
      if (!near.length) continue;
      // the inside face looks toward the middle of the piece
      const inSign = mid.clone().applyMatrix4(inv).getComponent(t) >= 0 ? 1 : -1, inside = (inSign > 0 ? '+' : '-') + 'xyz'[t];
      const steps = new Set(this.guide.hardware.filter(h => h.panel === it.p.key && h.step >= it.p.step && h.dir === inside).map(h => h.step));
      if (!steps.size) continue;
      // the hinge edge: the door's edge nearest its hinges; the door turns about that edge's line on the inside face,
      // outward, away from the piece
      let best = null;
      for (const k of [0, 1, 2]) if (k !== t) for (const sg of [-1, 1]) {
        const d = near.reduce((a, { l }) => a + Math.abs(l.getComponent(k) - sg * half[k]), 0) / near.length;
        if (!best || d < best.d) best = { d, k, sg };
      }
      const axis = new THREE.Vector3().setComponent(3 - t - best.k, 1);
      const pivot = new THREE.Vector3().setComponent(best.k, best.sg * half[best.k]).setComponent(t, inSign * half[t]);
      const out = new THREE.Vector3().setComponent(t, -inSign);
      const R = new THREE.Quaternion().setFromAxisAngle(axis, axis.clone().cross(pivot.clone().negate()).dot(out) >= 0 ? PI / 2 : -PI / 2);
      o.swing = { steps, R, shift: pivot.clone().sub(pivot.clone().applyQuaternion(R)) };
    }
  }

  seeThrough(o) {
    const M = (this.ctxMats ||= {
      body: new THREE.MeshStandardMaterial({ color: '#ECE7DD', roughness: 1, transparent: true, opacity: 0.42, depthWrite: false }),
      edge: new THREE.LineBasicMaterial({ color: '#8F8778', transparent: true, opacity: 0.75 }),
    });
    o.context = true; o.mats = []; // never glows as new
    o.inner.traverse(m => {
      if (m.isMesh) { m.material = M.body; m.castShadow = false; m.receiveShadow = false; m.renderOrder = -1; }
      else if (m.isLineSegments) m.material = M.edge;
    });
  }

  addObj(o) {
    o.group = new THREE.Group(); const built = o.build();
    o.inner = built.group || built; o.spinnable = !!built.spinnable;
    o.group.add(o.inner); o.group.userData.obj = o;
    o.mats = [];
    // each object gets its own materials so it can glow on its own; pieces of the same part that come in the same step
    // glow together, so they share them (fewer materials for the GPU to switch between)
    const shared = o.matKey ? (this.matCache[o.matKey] ||= new Map()) : null;
    const own = x => { let c = shared?.get(x); if (!c) { c = x.clone(); shared?.set(x, c); } return c; };
    o.inner.traverse(m => {
      if (!m.isMesh || m.material === this.M.hole) return;
      m.material = Array.isArray(m.material) ? m.material.map(own) : own(m.material);
      [].concat(m.material).forEach(x => x.emissive && !o.mats.includes(x) && o.mats.push(x));
    });
    (o.parent ? this.byKey[o.parent].group : this.root).add(o.group);
    this.objs.push(o); this.byKey[o.key] = o; o.delays = {}; // seconds into each step before it starts moving
    o.sub = {}; // the sub-step of each step it comes in (0 when the step is not split)
    return o;
  }

  /** Stagger timings, labels and camera framing for every step, and for every sub-step of a big step (split). */
  planSteps() {
    this.plan = []; this.clearPaths(); // the lines hang on the boards: they would stretch the camera boxes
    this.objs.forEach(o => { o.sub = {}; o.tsub = 0; o.tdelay = 0; });
    for (let s = 0; s <= this.N; s++) {
      const moving = this.objs.filter(o => o.kind === PANEL && s > 0 && o.kfs.some((k, i) => i > 0 && k.s === s));
      const added = this.objs.filter(o => o.kind !== PANEL && o.kfs[0].s === s);
      const turning = this.objs.filter(o => o.turnStep === s);
      const parts = this.split && s > 0 ? this.splitParts(s, moving, added, turning) : [{ moving, added, turning }];
      const subs = parts.map((u, j) => this.planSub(s, j, u));
      // boards this step works on (moved, or getting fittings): never hidden as loose
      this.plan.push({ subs, involved: new Set(subs.flatMap(u => [...u.involved])) });
    }
    // cameras need world positions: evaluate each sub-step's end state
    for (let s = 0; s <= this.N; s++) this.plan[s].subs.forEach((pl, j) => this.planCam(s, j, pl));
  }

  /** The sub-steps of step s (../substeps.js), as lists of this viewer's objects. */
  splitParts(s, moving, added, turning) {
    const axis = v => { const a = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)], i = a.indexOf(Math.max(...a)); return (v.getComponent(i) >= 0 ? '+' : '-') + 'xyz'[i]; };
    // the side of the piece that faces the floor in a pose ("-y" = standing as finished, "-z" = lying on its back)
    const down = T => axis(new THREE.Vector3(0, -1, 0).applyQuaternion(T.R.clone().invert()));
    const P = this.guide.parts, guide = this.guide, step = guide.steps[s - 1], all = this.objs.filter(o => o.kind === PANEL);
    const endOf = o => { let k = null; for (const f of o.kfs) if (f.s <= s) k = f; return k; };
    const placed = k => k && k.s > 0;
    // the boards as they are at the end of the step: which part, in which pose ("" in its final place, a group's key in a
    // working position, null still loose) and where its middle is
    const where = {}, names = {};
    // the stretch of floor a board takes up while it is still loose: [x0, x1, z0, z1]
    const floorOf = o => { const k = o.kfs[0]; if (o.kfs.length < 2) return null; const b = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(...o.size)).applyMatrix4(new THREE.Matrix4().compose(k.P, k.Q, ONE)); return [b.min.x, b.max.x, b.min.z, b.max.z]; };
    for (const o of all) { const k = endOf(o); where[o.key] = { part: o.part, pose: placed(k) ? k.gk || '' : null, c: k ? k.P.toArray() : null, floor: floorOf(o) }; }
    const pose = o => new THREE.Matrix4().compose(endOf(o).P, endOf(o).Q, ONE);
    const sorted = moving.slice().sort((a, b) => this.orderOf(a, s) - this.orderOf(b, s));
    const joins = [];
    for (const h of guide.hardware) { const m = h.step <= s && this.pegOf(h); if (m) joins.push([h.panel, m]); }
    const joinedBy = key => joins.filter(j => j.includes(key)).map(j => (j[0] === key ? j[1] : j[0]));
    const boards = sorted.map(o => {
      const i = o.kfs.findIndex((k, n) => n > 0 && k.s === s), k = o.kfs[i], prev = o.kfs[i - 1], b = { key: o.key, part: o.part, c: k.P.toArray(), piece: this.pieces?.[s]?.get(o.key) ?? 0 };
      if (k.rigid && prev.T) {
        Object.assign(b, { rigid: k.rigid.key, angle: (prev.Q.angleTo(k.Q) * 180) / PI, down: down(k.T), from: down(prev.T) });
        const mine = new Set(moving.filter(x => x.kfs.some(f => f.s === s && f.rigid?.key === k.rigid.key)));
        b.whole = mine.size > 1 && all.every(x => mine.has(x) || x.context || !x.kfs.some((f, n) => n > 0 && f.s < s));
        names[k.rigid.key] ||= [...mine].map(x => P[x.part].name || '');
      } else {
        // boards joined by pegs, already in when this one comes
        const mine = this.orderOf(o, s);
        b.onto = [...new Set(joinedBy(o.key))].filter(x => { const y = this.byKey[x], f = y?.kfs[1]; return f && (f.s < s || (f.s === s && this.orderOf(y, s) < mine)) && where[x]?.pose === where[o.key].pose; });
      }
      if (k.slide) b.slide = axis(k.slide.clone().sub(k.rigid ? k.rigid.XB : k.P));
      return b;
    });
    // boards that touch no other one in their working position are only laid out; and what each new board rests against
    const boxOfEnd = o => { const k = endOf(o); return new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(...o.size)).applyMatrix4(new THREE.Matrix4().compose(k.P, k.Q, ONE)); };
    const up = all.filter(o => where[o.key].pose !== null).map(o => ({ o, b: boxOfEnd(o).expandByScalar(1.5) }));
    // a finished part (a drawer, a side frame) that ends up against what already stands there joins it
    const stood = up.filter(x => !x.o.context && !moving.includes(x.o) && x.o.kfs.some((f, n) => n > 0 && f.s < s));
    for (const k of new Set(boards.filter(b => b.rigid && !b.whole).map(b => b.rigid))) {
      const mine = boards.filter(b => b.rigid === k), boxes = up.filter(x => mine.some(b => b.key === x.o.key));
      if (boxes.some(a => stood.some(x => where[x.o.key].pose === where[a.o.key].pose && x.b.intersectsBox(a.b)))) mine.forEach(b => (b.joins = true));
    }
    for (const b of boards) {
      if (b.rigid) continue;
      const me = up.find(x => x.o.key === b.key);
      b.against = me ? up.filter(x => x !== me && x.b.intersectsBox(me.b)).map(x => x.o.key).sort() : [];
      b.lone = !b.against.length && !!where[b.key].pose;
    }
    for (const o of all) { const g = where[o.key].pose; if (g) (names[g] ||= []).push(P[o.part].name || ''); }
    const list = o => {
      const host = this.byKey[o.parent], at = o.kfs[0].P;
      const face = host ? axis(o.outDir.clone().applyQuaternion(endOf(host).Q)) : null;
      return { key: o.key, part: o.part, parent: o.parent, parentPart: host?.part, dir: o.dir, on: o.on, at: at.toArray(), pos: host ? at.clone().applyMatrix4(pose(host)).toArray() : null, face };
    };
    const hardware = added.map(list), fixes = hardware.filter(h => FASTENER.has(P[h.part].kind));
    // which other boards a screw goes into: those its shaft reaches, in the finished piece
    for (const h of fixes) h.joins = this.reached(h);
    // a fitting without its own drawn holes (a knob, a stand-in bracket) and a fitting drawn as a board take the screws
    // that hold them: the ones behind the knob, on the bracket, or inside the fitting's outline
    const dist = (a, b, ax) => Math.hypot(...a.map((v, i) => (i === ax ? 0 : v - b[i])));
    const flip = d => (d[0] === '+' ? '-' : '+') + d[1];
    for (const h of [...fixes, ...hardware.filter(x => P[x.part].kind === 'washer')]) {
      if (h.on) continue;
      const ax = 'xyz'.indexOf(h.dir?.[1]);
      const f = hardware.find(x => x !== h && x.parent === h.parent && ((P[x.part].kind === 'knob' && x.dir === flip(h.dir) && dist(x.at, h.at, ax) < 3)
        || (P[x.part].kind === 'bracket' && !P[x.part].shape && x.dir === h.dir && dist(x.at, h.at, ax) < 45)));
      if (f) { h.on = f.key; continue; }
      const p = new THREE.Vector3(...h.pos);
      const b = moving.find(o => P[o.part].fitting && o.key !== h.parent && new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(...o.size)).expandByScalar(8)
        .containsPoint(p.clone().applyMatrix4(pose(o).invert())));
      if (b) h.on = b.key;
    }
    // fittings on the parts list that the guide has not placed anywhere: they get a sub-step that says so
    const missing = (step.need || []).filter(([id, n]) => n > 0 && P[id] && P[id].in_box !== false && (P[id].kind !== PANEL || P[id].fitting) && toolType(P[id].name) === 'other'
      && !guide.hardware.some(h => h.part === id) && !guide.panels.some(p => p.part === id));
    const units = splitStep(guide, step, { boards, hardware, turning: turning.map(list), where, names, missing });
    const objs = keys => keys.map(k => this.byKey[k]);
    // nothing to show: look at the loose boards the step takes, if there are any
    const taken = new Set((step.need || []).map(([id]) => id)), look = all.filter(o => taken.has(o.part) && where[o.key].pose === null);
    return units.map(u => ({ moving: objs(u.boards), added: objs(u.hardware), turning: objs(u.turning), title: u.title, short: u.short, need: u.need, unseen: u.unseen, turned: u.turned, look }));
  }

  /** The board a dowel or cam screw joins its own board to (guide.js pegHole), or null. */
  pegOf(h) {
    this.pegs ||= new WeakMap();
    if (!this.pegs.has(h)) this.pegs.set(h, pegHole(h, this.guide.parts, this.guide.panels)?.panel || null);
    return this.pegs.get(h);
  }

  /** The boards a fastener's shaft goes into besides its own, in the finished piece. */
  reached({ key }) {
    const h = this.guide.hardware.find(x => x.key === key), host = this.byKey[h.panel], out = [];
    const last = o => o.kfs[o.kfs.length - 1], len = this.guide.parts[h.part].len_mm || 40;
    const a = this.byKey[key].kfs[0].P, d = dirVec(h.dir);
    for (const o of this.objs) {
      if (o.kind !== PANEL || o === host || o.context) continue;
      const inv = new THREE.Matrix4().compose(last(o).P, last(o).Q, ONE).invert().multiply(new THREE.Matrix4().compose(last(host).P, last(host).Q, ONE));
      const box = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(...o.size));
      let mm = 0;
      for (let t = 0; t <= len; t += 2) if (box.containsPoint(a.clone().addScaledVector(d, -t).applyMatrix4(inv))) mm += 2;
      if (mm >= 5) out.push(o.key);
    }
    return out;
  }

  /** Timings and labels of sub-step j of step s (the whole step when it is not split). */
  planSub(s, j, { moving, added, turning, title = null, short = null, need = null, unseen = false, turned = false, look = [] }) {
    moving.forEach(o => (o.sub[s] = j)); added.forEach(o => (o.sub[s] = j)); turning.forEach(o => (o.tsub = j));
    // one start time per object; a group that turns over moves as one, so its boards share one start
    const unitOf = o => { const k = o.kfs.find((f, i) => i > 0 && f.s === s); return k?.rigid ? `group ${k.rigid.key}` : o.key; };
    // a board that goes onto the pegs of another one in the step (planPegs) comes after it
    const units = [...new Set(moving.slice().sort((a, b) => (a.ontoDepth || 0) - (b.ontoDepth || 0)).map(unitOf))];
    moving.forEach(o => (o.delays[s] = units.indexOf(unitOf(o)) * 0.3));
    const hwStart = units.length ? units.length * 0.3 + 0.9 : 0, gap = Math.min(0.12, 1.6 / Math.max(1, added.length));
    // insert hardware panel by panel so the eye can follow; a fitting before the screws that hold it
    const fastener = o => (FASTENER.has(o.kind) ? 1 : 0);
    added.slice().sort((a, b) => fastener(a) - fastener(b) || (a.parent > b.parent ? 1 : a.parent < b.parent ? -1 : 0)).forEach((o, i) => (o.delays[s] = hwStart + i * gap));
    // cam locks turn one after another once everything else in the step is in
    const before = [...moving, ...added].map(o => o.delays[s]), tStart = before.length ? Math.max(...before) + DUR * 0.8 : 0;
    turning.forEach((o, i) => (o.tdelay = tStart + i * Math.min(0.25, 1.6 / turning.length)));
    const span = Math.max(0, ...before, ...turning.map(o => o.tdelay));

    const labels = [];
    if (s === 0) this.objs.filter(o => o.kind === PANEL && !o.context).forEach(o => labels.push({ o, text: o.part, big: true }));
    else {
      const seen = new Set();
      for (const o of [...moving, ...added]) {
        if (o.context) continue; // furniture from another box: the step text names it
        if (o.kind !== PANEL && seen.has(o.part)) continue; seen.add(o.part); // every board its own tag (both B boards)
        labels.push({ o, text: o.kind === PANEL ? o.part : `${o.part} ${this.guide.parts[o.part].name.toLowerCase()}`, isNew: !turned || o.kind !== PANEL });
      }
      if (turning[0]) labels.push({ o: turning[0], text: turning[0].kind === 'cam_lock' ? '½ turn clockwise' : 'Turn', isNew: true });
      const hosts = new Set([...added, ...turning].map(o => o.parent));
      hosts.forEach(k => { const p = this.byKey[k]; if (p && !p.context && !seen.has(p.part)) { labels.push({ o: p, text: p.part }); if (!title) seen.add(p.part); } }); // in a sub-step every board its fittings go into has its tag
    }
    const involved = new Set([...moving, ...[...added, ...turning].map(o => this.byKey[o.parent]).filter(Boolean)]);
    if (!moving.length && !added.length && !turning.length) look.forEach(o => { labels.push({ o, text: o.part }); involved.add(o); });
    return { moving, added, turning, span, labels, involved, title, short, need, unseen, turned, look };
  }

  /** Camera framing (wide, close-up, whole piece) and tag spots for sub-step j of step s, at its end. */
  planCam(s, j, pl) {
    this.applyState(s, Infinity, j);
    this.root.updateMatrixWorld(true);
    const focus = s === 0 ? this.objs.filter(o => o.kind === PANEL && !o.context) : [...pl.moving, ...pl.added, ...pl.turning];
    const all = this.objs.filter(o => o.group.visible);
    // off the floor: fitted or in its group (a board that comes in a later sub-step of this step is still on the floor),
    // and the fittings on such boards; dowels in a board still lying on the floor do not stretch the view to the floor
    const loose = o => (o.kind === PANEL ? !!o.kfs[1] && (o.kfs[1].s > s || (o.kfs[1].s === s && (o.sub[s] ?? 0) > j)) : !!this.byKey[o.parent] && loose(this.byKey[o.parent]));
    let placed = all.filter(o => !loose(o));
    // a board of a sub-step is watched going onto the piece it belongs to (the drawer being built, not the cabinet behind it too)
    if (this.split && pl.title && pl.moving.length) placed = this.joinedTo(pl.moving, placed);
    const wide = this.boxOf(all.length ? all : this.objs);
    const outs = [...pl.added, ...pl.turning].map(o => o.outDir.clone().applyQuaternion(o.group.parent.getWorldQuaternion(new THREE.Quaternion())));
    const avg = outs.reduce((a, v) => a.add(v), new THREE.Vector3());
    let dir = new THREE.Vector3(0.45, 0.62, 0.85);
    if (avg.length() > 0.3 * outs.length && outs.length) { avg.normalize(); dir = avg.clone().multiplyScalar(1.1).add(new THREE.Vector3(0.3, 0.55, 0.35)); if (avg.y > 0.8) dir.add(new THREE.Vector3(0.1, 0, 0.6)); }
    if (s === 0) dir = new THREE.Vector3(0, 0.8, 0.62);
    // what the step works on: the pieces it moves or fits, with everything they are joined to by then (the same working
    // position, or the piece as it stands). Other assemblies on the floor stay out: framing them all aims between them
    const poseOf = o => { let k = null; for (const f of o.kfs) if (f.s <= s) k = f; return k?.gk || 'place'; };
    const poses = new Set([...pl.involved].map(poseOf));
    const joined = placed.filter(o => pl.involved.has(o) || poses.has(poseOf(o.kind === PANEL ? o : this.byKey[o.parent])));
    const looked = pl.look?.filter(o => o.group.visible) || [];
    const fbox = this.boxOf(focus.length ? focus : s > 0 && looked.length ? looked : s > 0 && placed.length ? placed : all); // nothing new: look at what is built
    const eyeOf = v => v.target.clone().add(v.dir.clone().multiplyScalar((v.r / Math.tan((this.cam.fov * PI) / 360)) * 1.05));
    const cam = { wide: this.camFrom(s === 0 ? fbox : focus.length && pl.moving.length ? wide : fbox.union ? fbox : wide, dir, 1.05) };
    if (s > 0 && !pl.moving.length && (pl.added.length || pl.turning.length)) {
      const first = (pl.added[0] || pl.turning[0]);
      const p0 = first.group.getWorldPosition(new THREE.Vector3());
      // a sub-step's pieces are one action, so the close-up holds them all; a whole step shows the first place
      const near = [...pl.added, ...pl.turning].filter(o => pl.title && this.split || o.group.getWorldPosition(new THREE.Vector3()).distanceTo(p0) < 0.16);
      // close-up with context: the fittings plus the part of their board around them (up to 25 cm each way),
      // so it is clear which board and which edge they go into
      const nb = this.boxOf(near), ctx = nb.clone();
      new Set(near.map(o => o.parent)).forEach(k => { const b = this.byKey[k]; if (b) ctx.union(this.boxOf([b]).intersect(nb.clone().expandByScalar(0.25))); });
      // look at the face these fittings go into (caps on both sides of a chair would otherwise average to "from the front")
      const outsNear = near.map(o => o.outDir.clone().applyQuaternion(o.group.parent.getWorldQuaternion(new THREE.Quaternion())));
      const an = outsNear.reduce((a, v) => a.add(v), new THREE.Vector3());
      // at a slant to the holes (35°, from the front and right), as a manual draws it: looking straight down the holes
      // would shrink the lines that show the way in to dots
      const oblique = out => {
        const side = new THREE.Vector3(0.45, 0.62, 0.85).addScaledVector(out, -new THREE.Vector3(0.45, 0.62, 0.85).dot(out));
        return side.length() < 1e-3 ? dir : out.clone().multiplyScalar(Math.cos(0.61)).addScaledVector(side.normalize(), Math.sin(0.61));
      };
      const dNear = an.length() > 0.5 * outsNear.length ? oblique(an.normalize()) : dir;
      const best = this.clearView(near, ctx, dNear, eyeOf);
      cam.detail = best.view; pl.fade = best.fade;
      cam.wide = this.camFrom(fbox.clone().union(this.boxOf(near)), dir, 1.1);
    }
    const kfAt = o => o.kfs.find(k => k.s === s) || o.kfs[o.kfs.length - 1];
    // a back board that comes in is watched from behind; not when the whole piece turns or stands up with its back in it
    const fromBack = pl.moving.some(o => !kfAt(o).rigid && kfAt(o).P.z < this.finalBox.min.z + 10);
    // a small board in a big piece (a drawer side in a wardrobe): itself and what is around it, not the whole piece
    const around = this.boxOf(joined);
    if (this.split && pl.title && pl.moving.length) { const b = this.boxOf(pl.moving), z = b.getSize(new THREE.Vector3()); around.intersect(b.expandByScalar(Math.max(0.35, 0.6 * Math.max(z.x, z.y, z.z)))); }
    if (s > 0 && pl.moving.length) {
      const d = new THREE.Vector3(0.75, 0.48, 0.85).add(fromBack ? new THREE.Vector3(-1.4, 0, -1.6) : new THREE.Vector3());
      cam.wide = this.camFrom(around, d, 1.05);
      // a board of a sub-step that ends up behind another one from there (the right side of a drawer) is watched from
      // the other hand
      if (this.split && pl.title && pl.moving.length <= 4) {
        const seen = v => pl.moving.filter(o => this.anchorFor(o, eyeOf(v), []).seen).length;
        const other = this.camFrom(around, new THREE.Vector3(-d.x, d.y, d.z), 1.05);
        if (!seen(cam.wide) && seen(other)) cam.wide = other;
      }
    }
    // the whole piece as it stands after this step (the landing preview keeps it in view at every step)
    const standing = this.objs.filter(o => o.kind === PANEL && o.group.visible);
    cam.whole = this.camFrom(this.boxOf(standing.length ? standing : all), new THREE.Vector3(0.75, 0.5, 0.95), 1.08);
    pl.cam = cam;
    const view = this.wideOnly ? cam.whole : cam.detail || cam.wide; // the view the tags are first seen in
    const eye = eyeOf(view);
    const boards = this.objs.filter(o => o.kind === PANEL && o.group.visible), boxes = new Map(boards.map(o => [o, new THREE.Box3().setFromObject(o.inner)]));
    for (const l of pl.labels) {
      if (l.o.kind !== PANEL || !l.o.group.visible) continue;
      const a = this.anchorFor(l.o, eye, boards.filter(x => x !== l.o).map(x => boxes.get(x)));
      l.anchor = a.at; l.hidden = s > 0 && !a.seen;
    }
    // a board the view cannot see at all (a drawer inside the closed cabinet) gets no tag: it would float on the board in
    // front of it and name that one wrongly. Unless that leaves no board tag at all
    if (pl.labels.some(l => l.o.kind === PANEL && l.hidden) && !pl.labels.some(l => l.o.kind === PANEL && l.anchor && !l.hidden)) pl.labels.forEach(l => (l.hidden = false));
  }
  /** The close-up of the fittings `near`, framed on `box`, from a side where they can be seen. The usual side (dir) is
   *  kept while it shows them; else the camera goes round and over the piece to the side that shows the most of them,
   *  turning as little as it can (a cam lock on the far side of a leg, a screw driven in from inside the cabinet).
   *  When no side shows at least half of them (inside a closed cabinet, in a joint), the boards in the way are
   *  returned in `fade`, to be drawn see-through while the close-up is on show (goCam). */
  clearView(near, box, dir, eyeOf) {
    const some = near.length > 12 ? near.filter((_, i) => i % Math.ceil(near.length / 12) === 0) : near;
    const V = () => new THREE.Vector3(), q = new THREE.Quaternion(), ray = new THREE.Raycaster();
    const walls = this.objs.filter(o => o.kind === PANEL && o.group.visible && !o.context).map(o => ({ o, inv: o.group.matrixWorld.clone().invert(),
      half: new THREE.Vector3(...o.size).multiplyScalar(0.5), meshes: this.guide.parts[o.part].shape ? [o.inner] : null }));
    if (this.wall?.visible) walls.push({ o: null, inv: this.wall.matrixWorld.clone().invert(), half: new THREE.Vector3(this.wall.geometry.parameters.width / 2, this.wall.geometry.parameters.height / 2, 0.5) });
    // where the straight line a-b enters and leaves the box a board fills, as shares of its length; null = past it
    const cross = (w, a, b) => {
      const p = a.clone().applyMatrix4(w.inv), d = b.clone().applyMatrix4(w.inv).sub(p); let t0 = 0, t1 = 1;
      for (let i = 0; i < 3; i++) {
        const P = p.getComponent(i), D = d.getComponent(i), h = w.half.getComponent(i);
        if (Math.abs(D) < 1e-9) { if (Math.abs(P) > h) return null; continue; }
        const u = (-h - P) / D, v = (h - P) / D; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
        if (t0 > t1) return null;
      }
      return [t0, t1];
    };
    const covers = (w, a, b) => {
      if (!cross(w, a, b)) return false;
      if (!w.meshes) return true;
      const d = b.clone().sub(a); ray.far = d.length(); ray.set(a, d.normalize()); // a shaped part does not fill its box
      return ray.intersectObjects(w.meshes, true).length > 0;
    };
    // what has to be seen of a fitting: the spot just above its outer end, or above its hole when it is sunk in its board
    const marks = some.map(o => {
      const b = new THREE.Box3().setFromObject(o.inner), c = b.getCenter(V()), h = b.getSize(V()).multiplyScalar(0.5);
      const out = o.outDir.clone().applyQuaternion(o.group.parent.getWorldQuaternion(q)), at = o.group.getWorldPosition(V());
      let end = c.addScaledVector(out, Math.abs(out.x) * h.x + Math.abs(out.y) * h.y + Math.abs(out.z) * h.z);
      const own = walls.find(w => w.o && w.o.key === o.parent);
      if (own && !own.meshes) { const x = cross(own, end, end.clone().add(out)); if (x && x[0] === 0) end.addScaledVector(out, x[1]); }
      else { const sunk = at.sub(end).dot(out); if (sunk > 0) end.addScaledVector(out, sunk); }
      // a big fitting counts for more: of a knob and the screw behind it, the knob is what to look at
      return { at: end.addScaledVector(out, 0.003), out, own, k: h.x * h.y + h.y * h.z + h.z * h.x };
    });
    const total = marks.reduce((a, m) => a + m.k, 0) || 1;
    const look = d => {
      const view = this.camFrom(box, d, 1.5, 0.14), eye = eyeOf(view);
      if (eye.y < 0.03) return null; // under the floor
      let seen = 0, open = 0; const fade = new Map();
      for (const m of marks) {
        const mine = m.own && covers(m.own, eye, m.at), flat = eye.clone().sub(m.at).normalize().dot(m.out) < 0.17; // edge on, a hole is a line
        const inWay = walls.filter(w => covers(w, eye, m.at));
        if (!mine) open += m.k / total;
        if (!inWay.length && !flat) seen += m.k / total;
        inWay.forEach(w => fade.set(w.o || this.wall, 1));
      }
      return { view, fade: [...fade.keys()], seen, score: 10 * seen + 3 * open + 1.5 * view.dir.dot(base) };
    };
    const base = dir.clone().normalize();
    let best = look(base);
    if (best?.seen > 0.999) return { view: best.view, fade: [] };
    const tries = [];
    for (const up of [0.35, 0.8, 1.2, -0.3]) for (let i = 0; i < 12; i++) { const a = 0.49 + (i * PI) / 6; tries.push(new THREE.Vector3(Math.sin(a) * Math.cos(up), Math.sin(up), Math.cos(a) * Math.cos(up))); }
    for (const d of tries) { const x = look(d); if (x && (!best || x.score > best.score + 1e-6)) best = x; }
    if (!best) return { view: this.camFrom(box, base, 1.5, 0.14), fade: [] };
    return { view: best.view, fade: best.seen < 0.5 ? best.fade : [] };
  }
  /** Draw these boards (or the wall) see-through, and all others as they are. */
  setFade(list = []) {
    if (this.faded?.list === list) return;
    this.faded?.was.forEach((mat, m) => { m.material = mat; });
    const was = new Map(), M = this.fadeMats ||= new THREE.MeshStandardMaterial({ color: '#ECE7DD', roughness: 1, transparent: true, opacity: 0.22, depthWrite: false });
    for (const o of list) (o.inner || o).traverse(m => { if (m.isMesh && m.material !== this.M.hole) { was.set(m, m.material); m.material = M; } });
    this.faded = { list, was };
  }
  /** The given boards and everything they are joined to: boards that touch, one after the other, with their fittings. */
  joinedTo(moving, placed) {
    const boards = placed.filter(o => o.kind === PANEL), box = new Map(boards.map(o => [o, this.boxOf([o]).expandByScalar(0.004)]));
    const seen = new Set(moving), queue = [...moving];
    while (queue.length) { const a = box.get(queue.pop()); if (a) for (const o of boards) if (!seen.has(o) && a.intersectsBox(box.get(o))) { seen.add(o); queue.push(o); } }
    return placed.filter(o => seen.has(o) || seen.has(this.byKey[o.parent]));
  }

  /** The sub-steps of step s for the step panel: [{title, short, need, parts (put in), turns (cam locks tightened),
   *  unseen (its pieces are not in the 3D view)}]. Each has a title made from the guide, also when the step has only
   *  one; null when nothing goes in, moves or turns in it (or the viewer shows whole steps). */
  subsOf(s) {
    return (this.plan?.[s]?.subs || []).map(u => ({ title: u.title, short: u.short, need: u.need,
      parts: [...new Set(u.added.map(o => o.part))], turns: u.turning.length, unseen: u.unseen }));
  }
  /** The plan of the sub-step on show. */
  get pl() { return this.plan[this.cur].subs[this.sub] || this.plan[this.cur].subs[0]; }

  /** Where on board o its tag goes (in o.group's own coordinates): the candidate spot the eye sees first and that is
   *  furthest from other boards, so a side panel's tag does not sit where a shelf joins it and read as the shelf's. */
  anchorFor(o, eye, others) {
    const b = new THREE.Box3().setFromObject(o.inner), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    const ax = [0, 1, 2].sort((i, j) => s.getComponent(j) - s.getComponent(i));
    const shown = m => { for (let x = m; x; x = x.parent) if (!x.visible) return false; return true; };
    const ray = new THREE.Raycaster(), offs = [0, -0.3, 0.3];
    let best = null;
    const tryAt = (p, cost) => {
      ray.set(eye, p.clone().sub(eye).normalize());
      const hit = ray.intersectObjects(this.root.children, true).find(h => h.object.isMesh && shown(h.object));
      let owner = hit?.object; while (owner && !owner.userData.obj) owner = owner.parent;
      const seen = owner?.userData.obj === o;
      const clear = others.length ? Math.min(0.25, ...others.map(ob => ob.distanceToPoint(p))) : 0.25;
      const score = (seen ? 10 : 0) + clear * 8 - cost;
      if (!best || score > best.score) best = { score, p, seen };
    };
    for (const u of offs) for (const w of offs) {
      const p = c.clone();
      p.setComponent(ax[0], c.getComponent(ax[0]) + u * s.getComponent(ax[0]));
      p.setComponent(ax[1], c.getComponent(ax[1]) + w * s.getComponent(ax[1]));
      tryAt(p, (Math.abs(u) + Math.abs(w)) * 0.5);
    }
    // a hollow part (a folded drawer body, a frame) has nothing in its middle: try its walls before calling it hidden
    if (!best.seen) for (let i = 0; i < 3; i++) for (const d of [-0.47, 0.47]) {
      const p = c.clone(); p.setComponent(i, c.getComponent(i) + d * s.getComponent(i));
      tryAt(p, 1);
    }
    return { at: o.group.worldToLocal(best.p.clone()), seen: best.seen };
  }
  boxOf(objs) { const b = new THREE.Box3(); objs.forEach(o => b.expandByObject(o.group)); return b.isEmpty() ? new THREE.Box3(new THREE.Vector3(-0.3, 0, -0.3), new THREE.Vector3(0.3, 0.6, 0.3)) : b; }
  camFrom(box, dir, pad, minR = 0.12) {
    const c = box.getCenter(new THREE.Vector3()), r = Math.max(minR, (box.getSize(new THREE.Vector3()).length() / 2) * pad);
    return { target: c, dir: dir.clone().normalize(), r };
  }

  /** Put every object where it is at step s, sub-step j; el = seconds into the sub-step (Infinity = finished).
   *  Parts of an earlier sub-step are in place; parts of a later one are where they were at the end of step s - 1. */
  applyState(s, el, j = this.sub) {
    for (const o of this.objs) {
      let k = null; for (const f of o.kfs) if (f.s <= s) k = f;
      if (!k) { o.group.visible = false; continue; }
      let idx = o.kfs.indexOf(k), isNew = k.s === s && s > 0, oel = el;
      if (isNew && (o.sub[s] ?? 0) !== j) {
        if ((o.sub[s] ?? 0) < j) oel = Infinity;
        else {
          k = null; for (const f of o.kfs) if (f.s < s) k = f;
          if (o.ghost) o.ghost.visible = false;
          if (!k) { o.group.visible = false; continue; }
          idx = o.kfs.indexOf(k); isNew = false;
        }
      }
      // hideLoose (landing preview): boards still lying on the floor are left out once building has started
      if (this.hideLoose && s > 0 && idx === 0 && o.kind === PANEL && o.kfs.length > 1 && !this.plan?.[s]?.involved.has(o)) { o.group.visible = false; continue; }
      const delay = o.delays[s] ?? 0;
      if (isNew && idx === 0 && o.parent && oel < delay) { o.group.visible = false; continue; }
      o.group.visible = true;
      const p = !isNew || this.RM ? 1 : ease(Math.min(1, Math.max(0, (oel - delay) / DUR)));
      o.prog = p;
      if (isNew) {
        const prev = idx > 0 ? o.kfs[idx - 1] : null;
        // sliding in (planSlides): turn and travel to the spot outside first, then straight in
        if (prev) poseOnWay(o.group.position, o.group.quaternion, prev, k, p, o.arc);
        else { o.group.position.lerpVectors(k.fromP || k.P, k.P, p); o.group.quaternion.copy(k.Q); }
        o.inner.rotation.x = o.spinnable ? (1 - p) * 6 * PI : 0;
      } else { o.group.position.copy(k.P); o.group.quaternion.copy(k.Q); o.inner.rotation.x = 0; }
      // a door being worked on from the inside stands open (planSwings), once it hangs in its place
      const open = o.swing && idx > 0 && !this.finished && o.swing.steps.has(s);
      if (open) { o.group.position.add(_mid.copy(o.swing.shift).applyQuaternion(o.group.quaternion)); o.group.quaternion.multiply(o.swing.R); }
      o.endP = k.P; o.endQ = k.Q; o.endOpen = open; // where it is at the end of this (sub-)step, for the hinge leaves
      if (o.turnStep) {
        const t = s !== o.turnStep ? s > o.turnStep : o.tsub !== j ? o.tsub < j : null;
        const tp = t != null ? +t : this.RM ? 1 : ease(Math.min(1, Math.max(0, (el - o.tdelay) / DUR)));
        o.inner.rotation.x = -PI * tp;
      }
      if (o.ghost) o.ghost.visible = isNew && !open && s === o.kfs[o.kfs.length - 1].s && !this.RM && oel < delay + DUR * 0.98;
    }
    for (const L of this.leaves || []) this.poseLeaf(L, s, j);
    (this.turnArrows || []).forEach(t => (t.a.visible = t.s === s && t.o.tsub === j));
    if (this.wall) this.wall.visible = s >= this.guide.scene.wall_step;
  }

  /* ---------- per-frame ---------- */
  frame(now) {
    if (!this.guide) return;
    const pl = this.pl, cycle = DUR + pl.span + 2.2 * this.animationSpeed;
    const el = this.RM || this.finished
      ? Infinity
      : this.animationPaused
        ? this.pausedAt
        : ((now - this.t0) * this.animationSpeed / 1000) % cycle;
    this.applyState(this.cur, el);
    const pulse = 0.5 + 0.5 * Math.sin(now / 260), acc = new THREE.Color(this.colors.accent);
    const fresh = this.finished ? new Set() : new Set([...(pl.turned ? [] : pl.moving), ...pl.added, ...pl.turning]); // a piece only turned over is not new
    for (const o of this.objs) {
      const glow = this.cur > 0 && fresh.has(o) ? (o.kind === PANEL ? 0.05 + 0.1 * pulse : 0.2 + 0.3 * pulse) : 0;
      const f = this.flash && this.flash.part === o.part && now < this.flash.until ? 0.55 * pulse + 0.2 : 0;
      o.mats.forEach(m => m.userData.base ? markNew(m, acc, Math.max(glow, f)) : m.emissive.copy(acc).multiplyScalar(Math.max(glow, f) * (m.userData.glowGain ??= glowGain(m))));
    }
    if (this.tween) {
      const p = Math.min(1, (now - this.tween.start) / (this.tween.ms || 900)), e = ease(p);
      this.cam.position.lerpVectors(this.tween.p0, this.tween.p1, e); this.ctrl.target.lerpVectors(this.tween.t0, this.tween.t1, e);
      if (p >= 1) this.tween = null;
    }
    // zoom glides: each frame takes a share of what is left, so a wheel notch eases in instead of jumping
    if (this.zoomGoal) {
      const z = this.zoomGoal, left = Math.log(z.f);
      const step = Math.abs(left) < 0.003 || this.RM ? z.f : Math.exp(left * 0.28);
      this.applyZoom(step, z.x, z.y); z.f /= step;
      if (z.f === 1 || Math.abs(Math.log(z.f)) < 1e-4) this.zoomGoal = null;
    }
    this.ctrl.update(); this.R.render(this.S, this.cam); this.placeLabels(); this.placeDims();
  }

  /* ---------- controls ---------- */
  setStep(s, instant = false, sub = 0) {
    this.cur = Math.max(0, Math.min(this.N, s)); this.detail = true; this.finished = false; this.t0 = performance.now();
    this.sub = Math.max(0, Math.min(this.plan[this.cur].subs.length - 1, sub));
    this.animationPaused = false;
    this.pausedAt = 0;
    this.buildLabels(); this.goCam(instant);
  }
  hasDetail() { return !this.finished && !!this.plan && !!this.pl.cam.detail; }
  setDetail(v) { this.detail = v; this.goCam(false); }
  replay() {
    this.t0 = performance.now();
    this.animationPaused = false;
    this.pausedAt = 0;
    this.goCam(false);
  }
  stepAnimation(delta) {
    if (this.RM || this.finished || this.cur === 0) return;

    const end = DUR + this.pl.span;

    if (!this.animationPaused) {
      this.toggleAnimationPause();
    }

    const position = Math.min(this.pausedAt, end);

    this.pausedAt = Math.max(
      0,
      Math.min(position + delta, end)
    );
  }
  
  setAnimationSpeed(speed) {
    if (!Number.isFinite(speed) || speed <= 0) return;

    const now = performance.now();
    const end = DUR + this.pl.span;
    const cycle = end + 2.2 * this.animationSpeed;

    let position = this.animationPaused
      ? this.pausedAt
      : ((now - this.t0) * this.animationSpeed / 1000) % cycle;

    if (position > end) {
      position = end + (position - end) * speed / this.animationSpeed;
    }

    if (this.animationPaused) {
      this.pausedAt = position;
    } else {
      this.t0 = now - (position * 1000) / speed;
    }

    this.animationSpeed = speed;
  }
  
  toggleAnimationPause() {
    const now = performance.now();
    const cycle = DUR + this.pl.span + 2.2 * this.animationSpeed;

    if (this.animationPaused) {
      this.t0 = now - (this.pausedAt * 1000) / this.animationSpeed;
      this.animationPaused = false;
    } else {
      this.pausedAt = ((now - this.t0) * this.animationSpeed / 1000) % cycle;
      this.animationPaused = true;
    }

    return this.animationPaused;
  }
  setLabels(v) { this.showLabels = v; this.buildLabels(); }
  /** Does the current step have printed distances to show? */
  hasSizes() { return !this.finished && this.cur > 0 && !!this.dims?.some(this.dimNow); }
  dimNow = d => d.step === this.cur && (this.byKey[d.key]?.sub[this.cur] ?? 0) === this.sub;
  setSizes(v) { this.showSizes = v; this.buildLabels(); }
  flashPart(part) { this.flash = { part, until: performance.now() + 1800 }; }
  isVisible(part) { return this.objs.some(o => o.part === part && o.group.visible); }
  setColors(colors) {
    this.colors = colors; this.M.edge.color.set(colors.edge);
    this.objs.forEach(o => { if (o.ghost) o.ghost.material.color.set(colors.accent); if (o.kind === PANEL) o.mats.forEach(m => m.map && m.color.set(colors.wood)); });
  }
  goCam(instant) {
    const c = this.pl.cam, v = this.finished && this.finCam ? this.finCam : this.wideOnly ? c.whole : this.detail && c.detail ? c.detail : c.wide;
    this.setFade(v === c.detail && this.pl.fade || NONE);
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1, I = this.insets;
    const fh = Math.max(0.35, (h - I.top - I.bottom) / h), fw = Math.max(0.35, (w - I.left - I.right) / w);
    const tv = Math.tan((this.cam.fov * PI) / 360) * fh, th = Math.tan((this.cam.fov * PI) / 360) * (this.cam.aspect || 1) * fw;
    const dist = Math.max(v.r / tv, v.r / th) * 1.05;
    // the view asked for is always in reach: held back by the limit, the camera would look at bare floor
    this.ctrl.maxDistance = Math.max(this.maxDist, dist * 1.1); this.cam.far = Math.max(40, dist * 3); this.cam.updateProjectionMatrix();
    const P = v.target.clone().add(v.dir.clone().multiplyScalar(dist));
    this.zoomGoal = null; this.moved = false;
    if (instant || this.RM) { this.cam.position.copy(P); this.ctrl.target.copy(v.target); this.tween = null; }
    else this.tween = { start: performance.now(), p0: this.cam.position.clone(), p1: P, t0: this.ctrl.target.clone(), t1: v.target.clone() };
  }
  /** Zoom by factor f (<1 = closer) toward the screen point x, y (client pixels); the centre of the view if left out. */
  zoomBy(f, x, y) {
    const r = this.canvas.getBoundingClientRect();
    if (x == null) { x = r.left + r.width / 2; y = r.top + r.height / 2; }
    this.tween = null; this.moved = true; this.onMove?.();
    const g = this.zoomGoal;
    this.zoomGoal = { f: (g ? g.f : 1) * f, x, y };
  }
  applyZoom(f, x, y) {
    const C = this.ctrl, cam = this.cam, r = this.canvas.getBoundingClientRect();
    const d = cam.position.distanceTo(C.target);
    const nd = Math.max(C.minDistance, Math.min(C.maxDistance, d * f));
    if (!d || nd === d) return;
    f = nd / d;
    // the point under the pointer, at the depth of the point we turn around: it stays under the pointer
    const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, cam);
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(fwd, C.target);
    const p = ray.ray.intersectPlane(plane, new THREE.Vector3()) || C.target.clone();
    cam.position.sub(p).multiplyScalar(f).add(p);
    C.target.sub(p).multiplyScalar(f).add(p);
  }
  /** Turn around point p from now on, gliding there; k < 1 also moves closer. */
  centreOn(p, k = 1) {
    const C = this.ctrl, off = this.cam.position.clone().sub(C.target);
    const d = Math.max(C.minDistance, Math.min(C.maxDistance, off.length() * k));
    this.zoomGoal = null;
    this.tween = { start: performance.now(), ms: 600, p0: this.cam.position.clone(), p1: p.clone().add(off.setLength(d)), t0: C.target.clone(), t1: p.clone() };
  }
  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return;
    this.R.setSize(w, h, false); this.cam.aspect = w / h;
    if (this.pathMats) Object.values(this.pathMats).forEach(m => m.resolution.set(w, h));
    // shiftX moves the picture sideways (a share of the width), e.g. to leave room for a caption over one side
    // insets: px covered by controls on each side; the picture's centre moves to the middle of what is left
    const I = this.insets, ox = w * (this.shiftX || 0) - (I.left - I.right) / 2, oy = -(I.top - I.bottom) / 2;
    if (ox || oy) this.cam.setViewOffset(w, h, ox, oy, w, h); else this.cam.clearViewOffset();
    this.cam.updateProjectionMatrix();
  }
  /** Px of the canvas covered by controls ({top, right, bottom, left}); camera framing keeps the model clear of them. */
  setInsets(i) { this.insets = { top: 0, right: 0, bottom: 0, left: 0, ...i }; this.resize(); }
  /** The finished piece from the front, slowly turning: no labels, nothing glowing. */
  setFinished(instant = false) {
    this.cur = this.N; this.sub = this.plan[this.N].subs.length - 1; this.finished = true; this.detail = false; this.t0 = performance.now();
    this.clearPaths();
    this.applyState(this.N, Infinity); this.root.updateMatrixWorld(true);
    const box = this.boxOf(this.objs.filter(o => o.group.visible && o.kind === PANEL));
    this.finCam = this.camFrom(box, new THREE.Vector3(0.75, 0.5, 0.95), 1.08);
    this.buildLabels(); this.goCam(instant);
  }

  /* ---------- labels ---------- */
  buildLabels() {
    this.labelsEl.innerHTML = ''; this.labelEls = [];
    this.buildDims(); this.buildPaths();
    if (!this.showLabels || !this.plan || this.finished) return;
    for (const l of this.pl.labels) {
      if (l.hidden) continue;
      const el = document.createElement('div');
      el.className = 'lab' + (l.isNew ? ' new' : '') + (l.big ? ' big' : ''); el.textContent = l.text;
      this.labelsEl.append(el); this.labelEls.push({ el, o: l.o, anchor: l.anchor });
    }
  }
  placeLabels() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, v = new THREE.Vector3(), items = [];
    for (const L of this.labelEls || []) {
      const { el, o } = L;
      if (!o.group.visible) { el.hidden = true; continue; }
      if (L.anchor) v.copy(L.anchor).applyMatrix4(o.group.matrixWorld);
      else if (o.kind === PANEL) new THREE.Box3().setFromObject(o.inner).getCenter(v);
      else o.group.getWorldPosition(v);
      v.project(this.cam);
      if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) { el.hidden = true; continue; }
      el.hidden = false; L.x = ((v.x + 1) / 2) * w; L.y = ((1 - v.y) / 2) * h;
      if (!L.w) { L.w = el.offsetWidth; L.h = el.offsetHeight; }
      items.push(L);
    }
    // tags never cover each other: one that would overlap a tag lower down is lifted, and its stem grows to its spot
    items.sort((a, b) => b.y - a.y);
    const placed = [];
    for (const L of items) {
      let lift = 0;
      for (let k = 0; k < 8; k++) {
        const bottom = L.y - 9 - lift, top = bottom - L.h, left = L.x - L.w / 2, right = L.x + L.w / 2;
        const hit = placed.find(r => left < r.right + 4 && right > r.left - 4 && top < r.bottom + 4 && bottom > r.top - 4);
        if (!hit) { placed.push({ left, right, top, bottom }); break; }
        lift += bottom - hit.top + 4;
      }
      const dx = Math.min(0, w - 4 - (L.x + L.w / 2)) || Math.max(0, 4 - (L.x - L.w / 2));
      L.el.style.left = L.x + 'px'; L.el.style.top = L.y + 'px'; L.el.style.setProperty('--lift', lift + 'px'); L.el.style.setProperty('--dx', dx + 'px');
    }
  }

  /* ---------- the way in ---------- */
  // Every small piece new in the sub-step gets a dashed line from its hole straight out, as a paper manual draws it:
  // there before the piece comes, so the eye finds the hole, and the piece slides in along it. Drawn in 3D on the
  // piece's board (so it moves with the board and boards in front hide it), a light band under it for dark boards.
  clearPaths() { this.pathObjs?.forEach(l => { l.parent?.remove(l); l.geometry.dispose(); }); this.pathObjs = []; }
  buildPaths() {
    this.clearPaths();
    if (!this.paths || !this.showLabels || !this.plan || this.finished || !this.cur) return;
    const byBoard = new Map();
    for (const o of this.pl.added) if (o.path && this.byKey[o.parent]) (byBoard.get(o.parent) || byBoard.set(o.parent, []).get(o.parent)).push(o.path);
    if (!byBoard.size) return;
    if (!this.pathMats) {
      const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
      this.pathMats = {
        halo: new LineMaterial({ color: 0xF6F3EC, linewidth: 5, transparent: true, opacity: 0.8, depthWrite: false }),
        // both see-through, so renderOrder puts the dashes over the band (solid ones would be drawn first, under it)
        dash: new LineMaterial({ color: 0x171512, linewidth: 2, dashed: true, dashSize: 6, gapSize: 4.5, transparent: true, depthWrite: false }),
      };
      Object.values(this.pathMats).forEach(m => m.resolution.set(w, h));
    }
    for (const [key, paths] of byBoard) {
      const geo = new LineSegmentsGeometry().setPositions(paths.flatMap(([a, b]) => [a.x, a.y, a.z, b.x, b.y, b.z]));
      for (const [m, order] of [[this.pathMats.halo, 1], [this.pathMats.dash, 2]]) {
        const l = new LineSegments2(geo, m); l.renderOrder = order; l.raycast = () => {};
        if (m.dashed) l.computeLineDistances();
        this.byKey[key].group.add(l); this.pathObjs.push(l);
      }
    }
  }

  /* ---------- printed distances ---------- */
  // Drawn over the 3D view like a manual's dimension: a black line with an arrow at each end between the board's edge
  // and the piece, short end marks across it, a thin mark from the piece to the line, and the printed number.
  buildDims() {
    this.dimEls?.forEach(d => { d.g.remove(); d.tag.remove(); }); this.dimEls = [];
    const list = this.showSizes && this.plan && !this.finished ? (this.dims || []).filter(this.dimNow) : [];
    if (!list.length) { if (this.dimSvg) this.dimSvg.hidden = true; return; }
    const NS = 'http://www.w3.org/2000/svg', el = (n, a = {}, p) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p?.append(e); return e; };
    if (!this.dimSvg) {
      this.dimSvg = el('svg', { class: 'dims', 'aria-hidden': 'true' });
      const defs = el('defs', {}, this.dimSvg);
      const mk = el('marker', { id: 'dim-arrow', viewBox: '0 0 10 10', refX: '10', refY: '5', markerWidth: '9', markerHeight: '9', markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' }, defs);
      el('path', { d: 'M0 1.2L10 5L0 8.8z', fill: 'currentColor' }, mk);
      this.labelsEl.before(this.dimSvg);
    }
    this.dimSvg.hidden = false;
    for (const d of list) {
      const g = el('g', {}, this.dimSvg);
      const halo = el('path', { class: 'dim-halo' }, g), ticks = el('path', { class: 'dim-tick' }, g);
      const line = el('line', { class: 'dim-line', 'marker-start': 'url(#dim-arrow)', 'marker-end': 'url(#dim-arrow)' }, g);
      const tag = document.createElement('div'); tag.className = 'dim-lab'; tag.textContent = `${d.mm} mm`;
      this.labelsEl.append(tag);
      this.dimEls.push({ d, g, halo, ticks, line, tag });
    }
  }
  placeDims() {
    if (!this.dimEls?.length) return;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, v = new THREE.Vector3();
    const px = (p, M) => { v.copy(p).applyMatrix4(M).project(this.cam); return v.z > 1 ? null : [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h]; };
    for (const D of this.dimEls) {
      const { d } = D, P = this.byKey[d.panel], H = this.byKey[d.key];
      const M = P?.group.matrixWorld;
      // only on a face the camera sees: a catch under the board has its distance drawn when the view turns to it
      const face = M && v.copy(d.out).transformDirection(M).dot(this.cam.position.clone().sub(new THREE.Vector3().copy(d.at).applyMatrix4(M))) > 0;
      const show = P?.group.visible && H?.group.visible && face;
      const a = show && px(d.a, M), b = show && px(d.b, M), at = show && px(d.at, M);
      const len = a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
      if (!a || !b || !at || len < 14) { D.g.style.display = 'none'; D.tag.hidden = true; continue; }
      D.g.style.display = ''; D.tag.hidden = false;
      const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len, nx = -uy * 7, ny = ux * 7;
      const f = n => n.toFixed(1);
      // end marks across the line at both ends, and the mark from the piece to the line (if the line runs beside it)
      const tick = ([x, y]) => `M${f(x - nx)} ${f(y - ny)}L${f(x + nx)} ${f(y + ny)}`;
      const lead = Math.hypot(b[0] - at[0], b[1] - at[1]) > 3 ? `M${f(at[0])} ${f(at[1])}L${f(b[0] + (b[0] - at[0]) * 0.15)} ${f(b[1] + (b[1] - at[1]) * 0.15)}` : '';
      const path = tick(a) + tick(b) + lead;
      D.ticks.setAttribute('d', path);
      D.halo.setAttribute('d', path + `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`);
      Object.entries({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] }).forEach(([k, n]) => D.line.setAttribute(k, f(n)));
      // the number on the middle of the line; beside it when the line is too short to hold it
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, wide = len > (D.tw ||= D.tag.offsetWidth) + 34;
      const off = wide ? 0 : ux > 0 ? -20 : 20; // beside it, on the upper side of the line
      D.tag.style.left = f(mx - uy * off) + 'px'; D.tag.style.top = f(my + ux * off) + 'px';
    }
  }

  /* ---------- part thumbnails ---------- */
  /** Pictures of the parts ({ id: data URL }); ids = only these. */
  thumbnails(ids = Object.keys(this.guide.parts)) {
    const out = {}, tc = document.createElement('canvas'); tc.width = tc.height = 220;
    const tr = new THREE.WebGLRenderer({ canvas: tc, antialias: true, alpha: true, preserveDrawingBuffer: true });
    const ts = new THREE.Scene(); ts.add(new THREE.HemisphereLight(0xffffff, 0x8b8f86, 0.9 * PI));
    const l = new THREE.DirectionalLight(0xffffff, 0.6 * PI); l.position.set(1, 2, 1.5); ts.add(l);
    const tcam = new THREE.PerspectiveCamera(28, 1, 0.1, 100000);
    for (const id of ids) {
      const part = this.guide.parts[id];
      let obj;
      if (part.kind === PANEL) {
        const inst = this.guide.panels.find(p => p.part === id);
        obj = makeBody(part, inst ? this.holesOf[inst.key] : [], this.M);
        dress(obj, part, lookFor(this.guide, id, this.finish), this.M, 0, true);
        const o = this.objs.find(x => x.key === inst?.key); if (o) obj.quaternion.copy(o.kfs[0].Q);
      } else {
        obj = makeHardware(part.kind, this.M, { len: part.len_mm, d: part.d_mm }, part).group; obj.rotation.set(0.35, -0.5, part.kind === 'cam_lock' ? PI / 2 + 0.3 : 0.25);
        // a hinge as it comes out of the box: open flat, as the manual's parts list draws it
        const L = (this.leaves || []).find(x => x.h.part === id && x.flat);
        if (L) { const pv = leafPivot(obj, L.prims); pv.quaternion.copy(L.flat.q); pv.position.copy(L.flat.p); }
      }
      const holder = new THREE.Group(); holder.add(obj); ts.add(holder);
      const box = new THREE.Box3().setFromObject(holder), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
      const dir = part.kind === PANEL ? new THREE.Vector3(0.55, 1, 1.15) : new THREE.Vector3(0.3, 0.55, 1);
      tcam.position.copy(c.clone().add(dir.normalize().multiplyScalar((size / 2 / Math.tan((14 * PI) / 180)) * 1.02))); tcam.lookAt(c);
      tr.render(ts, tcam); out[id] = tc.toDataURL('image/png'); ts.remove(holder);
    }
    tr.dispose(); tr.forceContextLoss(); // browsers keep few 3D contexts: colours can be changed many times
    return out;
  }
}
