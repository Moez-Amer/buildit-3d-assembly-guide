// Wood grain drawn in code: dark strokes on white, so the board's colour shows through when it is
// multiplied (3D view: map × colour; swatches: canvas "multiply"). Runs along the picture's height and repeats at its
// edges. One tile is GRAIN_MM of board: [across, along the grain].
export const GRAIN_MM = [300, 900];
const W = 512, H = 1024, TAU = Math.PI * 2;
const cache = new Map();

/** A canvas with one tile of grain ("oak", "pine", "walnut" or "fine"), drawn once per kind. */
export function grainCanvas(kind) {
  if (cache.has(kind)) return cache.get(kind);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  let seed = { oak: 11, pine: 23, walnut: 37, fine: 53 }[kind] || 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), R = (a, b) => a + rnd() * (b - a);
  // one line along the grain: whole waves over the height and drawn again a tile to each side, so the edges meet
  const line = (x0, amp, waves, phase, width, alpha, y0 = 0, y1 = H) => {
    x.strokeStyle = `rgba(48,26,10,${alpha})`; x.lineWidth = width;
    for (const dx of [-W, 0, W]) {
      x.beginPath();
      for (let y = y0; y <= y1; y += 8) { const px = x0 + dx + amp * Math.sin((y / H) * TAU * waves + phase); y === y0 ? x.moveTo(px, y) : x.lineTo(px, y); }
      x.stroke();
    }
  };
  // short pores
  const pores = (n, len, alpha) => { for (let i = 0; i < n; i++) { const y = R(0, H), l = R(len / 3, len); line(R(0, W), 1.2, 1, R(0, TAU), R(0.6, 1.4), R(alpha / 3, alpha), y, Math.min(H, y + l)); } };
  // a cathedral: nested arches of the growth rings, as on a flat-sawn board
  const arches = (cx, cy, n, gap, tall, alpha) => {
    for (let i = 0; i < n; i++) {
      const w = 10 + i * gap + R(-2, 2), h = tall * (0.35 + (i / n) * 0.65);
      x.strokeStyle = `rgba(48,26,10,${R(alpha * 0.5, alpha)})`; x.lineWidth = R(1, 2.6);
      for (const dy of [-H, 0, H]) { x.beginPath(); x.ellipse(cx, cy + dy, w, h, 0, 0, TAU); x.stroke(); }
    }
  };
  const lines = (n, wide, alpha, amp) => { for (let i = 0; i < n; i++) line(R(0, W), R(amp / 3, amp), 1 + Math.floor(R(0, 2)), R(0, TAU), R(0.6, wide), R(alpha / 4, alpha)); };
  if (kind === 'oak') { lines(46, 5, 0.13, 7); arches(W * 0.42, H * 0.5, 9, 11, H * 0.46, 0.17); pores(420, 60, 0.3); }
  else if (kind === 'pine') {
    lines(20, 9, 0.12, 8); arches(W * 0.6, H * 0.42, 6, 19, H * 0.44, 0.17);
    for (const [kx, ky, r] of [[W * 0.24, H * 0.3, 9], [W * 0.78, H * 0.86, 7]]) { // two small knots
      for (let i = 4; i >= 0; i--) { x.strokeStyle = 'rgba(70,34,10,.22)'; x.lineWidth = 2; x.beginPath(); x.ellipse(kx, ky, r + i * 4, (r + i * 4) * 1.7, 0, 0, TAU); x.stroke(); }
      x.fillStyle = 'rgba(70,34,10,.5)'; x.beginPath(); x.ellipse(kx, ky, r, r * 1.4, 0, 0, TAU); x.fill();
    }
  } else if (kind === 'walnut') { lines(34, 13, 0.18, 22); arches(W * 0.35, H * 0.6, 8, 15, H * 0.42, 0.24); pores(260, 44, 0.34); }
  else { lines(90, 3, 0.2, 3); pores(300, 90, 0.26); }
  cache.set(kind, c);
  return c;
}

/** A small picture of a look ({ color, grain, gloss }) for the colour choice: w × h pixels, as a data URL. */
export function swatchUrl(look, w = 112, h = 80) {
  const key = JSON.stringify([look, w, h]);
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = look.color; x.fillRect(0, 0, w, h);
  if (look.grain) { // the grain lies along the swatch's long side, as on a drawer front
    x.save(); x.globalCompositeOperation = 'multiply'; x.translate(0, h); x.rotate(-Math.PI / 2);
    x.drawImage(grainCanvas(look.grain), 70, 300, 200, 360, 0, 0, h, w); x.restore();
  }
  if (look.gloss) { x.fillStyle = 'rgba(255,255,255,.55)'; x.beginPath(); x.moveTo(w * 0.55, 0); x.lineTo(w * 0.8, 0); x.lineTo(w * 0.45, h); x.lineTo(w * 0.2, h); x.fill(); }
  const url = c.toDataURL('image/png');
  cache.set(key, url);
  return url;
}
