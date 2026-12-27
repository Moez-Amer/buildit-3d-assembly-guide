// Draws a finish (../finishes.js) on parts already built by parts3d.js: swaps the materials of the boards, keeps what
// was there before, and can put it back. One copy of a material per object and side, as in the rest of the viewer (each
// object glows on its own); the grain pictures and the materials for outlines and holes are shared by all.
import * as THREE from 'three';
import { luminance } from '../finishes.js';
import { grainCanvas, GRAIN_MM } from '../grain.js';

const textures = new Map();
// bump = the same picture read as height (dark = lower), for surfaces that can be felt
function grainMap(kind, bump = false) {
  const key = kind + bump;
  if (!textures.has(key)) {
    const t = new THREE.CanvasTexture(grainCanvas(kind));
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = bump ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.anisotropy = 8;
    textures.set(key, t);
  }
  return textures.get(key);
}
// on dark boards the dark outline and the dark hole disappear: the outline turns light, and the hole gets the light rim
// of raw board that a drilled hole in a dark board really shows
const DARK = 0.17;
let lightEdge = null, rimHole = null;
const edgeFor = () => (lightEdge ||= new THREE.LineBasicMaterial({ color: '#E2D8C6', transparent: true, opacity: 0.6 }));
function holeFor() {
  if (rimHole) return rimHole;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#CDB38C'; x.fillRect(0, 0, 64, 64);
  x.fillStyle = '#17120E'; x.beginPath(); x.arc(32, 32, 23, 0, 7); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return (rimHole = new THREE.MeshStandardMaterial({ map: t, roughness: 1 }));
}

// texture coordinates in millimetres of board: v along the part's longest side (the way grain runs), u across, seen
// from the axis each face looks along. "shift" moves the picture, so two boards side by side are not twins.
function grainUv(geo, shift) {
  geo.computeBoundingBox();
  const p = geo.attributes.position, n = geo.attributes.normal, s = geo.boundingBox.getSize(new THREE.Vector3()).toArray();
  const long = s.indexOf(Math.max(...s)), uv = new Float32Array(p.count * 2), N = [0, 0, 0], P = [0, 0, 0];
  for (let i = 0; i < p.count; i++) {
    N[0] = Math.abs(n.getX(i)); N[1] = Math.abs(n.getY(i)); N[2] = Math.abs(n.getZ(i));
    P[0] = p.getX(i); P[1] = p.getY(i); P[2] = p.getZ(i);
    const out = N.indexOf(Math.max(...N)), along = out === long ? (long + 1) % 3 : long, across = 3 - out - along;
    uv[2 * i] = P[across] / GRAIN_MM[0] + shift; uv[2 * i + 1] = P[along] / GRAIN_MM[1] + shift * 1.7;
  }
  return new THREE.BufferAttribute(uv, 2);
}

/** Colours the boards of `root` (a part's group from makeBody) in a look from lookFor, or puts them back (look = null).
 *  Outline and hole materials change with it. seed: any number, moves the grain from board to board. picture: for a
 *  part picture, whose stronger light would make a white board disappear on its light ground. */
export function dress(root, part, look, M, seed = 0, picture = false) {
  if (!look && !root.userData.dressed) return;
  root.userData.dressed = !!look;
  const def = part.material || 'wood', own = new Map();
  const target = q => (q.mat || def) === look.mat;
  // a piece of the part with a colour of its own (a badge, a contrast stripe) keeps it, unless the whole part has it
  const said = look && part.shape ? new Set(part.shape.filter(target).map(q => q.color || part.color || null)) : new Set();
  const takes = m => {
    if (m.userData.prim == null || !part.shape) return true;
    const q = part.shape[m.userData.prim];
    return target(q) && (said.size <= 1 || !q.color || q.color === part.color);
  };
  const make = side => {
    if (!own.has(side)) {
      const m = new THREE.MeshStandardMaterial({ color: look.color, map: look.grain ? grainMap(look.grain) : null, side,
        roughness: look.mat === 'fabric' ? 1 : look.gloss ? 0.16 : look.mat === 'metal' ? 0.5 : 0.68 }); // metal = powder coat, matt
      if (look.relief) { m.bumpMap = grainMap(look.relief, true); m.bumpScale = 2; }
      // the lights are set for wood: a white board would burn out on top and go grey at the side, so light looks reflect
      // a little less and give off a little of their own
      const L = luminance(look.color), pale = Math.min(1, Math.max(0, (L - 0.35) / 0.35));
      m.emissive.copy(m.color).multiplyScalar(picture ? 0 : 0.36 * pale);
      // and a front takes about three quarters of the light, which made oak look orange-brown: the darker looks get it
      // back, so a front shows the colour the look names
      m.color.multiplyScalar(picture ? 1 - 0.3 * pale : 1.26 - 0.7 * pale);
      m.userData.base = m.color.clone(); m.userData.own = m.emissive.clone(); m.userData.pull = 5.5 + 0.7 * L; m.userData.lamp = 0.3 + 0.3 * (1 - Math.min(1, L / 0.35)); own.set(side, m);
    }
    return own.get(side);
  };
  const dark = !!look && luminance(look.color) < DARK && !look.back;
  root.traverse(m => {
    if (!m.isMesh && !m.isLineSegments) return;
    const was = (m.userData.plain ||= m.material);
    if (m.isLineSegments) { m.material = dark && takes(m) ? edgeFor() : was; return; }
    if (was === M.hole) { m.material = dark ? holeFor() : was; return; }
    [].concat(m.material).forEach(x => x.userData.base && x.dispose());
    if (!look || !takes(m)) { m.material = was; if (m.userData.uv) m.geometry.setAttribute('uv', m.userData.uv); return; }
    m.userData.uv ||= m.geometry.attributes.uv;
    if (look.grain || look.relief) m.geometry.setAttribute('uv', grainUv(m.geometry, (seed * 0.37) % 1));
    // a thin back panel: only its printed side (the white one in parts3d.js); the raw side stays brown
    if (!Array.isArray(was)) m.material = make(look.back ? THREE.FrontSide : was.side);
    else m.material = was.map((x, i) => (look.back && i !== 4 ? x : make(THREE.FrontSide)));
  });
}

const _glow = new THREE.Color();
/** Glow of a new part: k = 0..1. On white the usual yellow light has nothing to add to and on black it turns brown, so a
 *  finished board takes on the marker colour itself, and a dark one also gives off more of it: half-mixed yellow on black
 *  or walnut looks like oak, not like "new". */
export function markNew(m, accent, k) {
  const w = Math.min(0.85, k && 0.3 + k * m.userData.pull * 0.7);
  m.color.copy(m.userData.base).lerp(accent, w);
  m.emissive.copy(m.userData.own).lerp(_glow.copy(accent).multiplyScalar(m.userData.lamp), w);
}
