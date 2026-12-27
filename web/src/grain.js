// Wood grain drawn in code: dark strokes on white, so the board's colour shows through when it is
// multiplied (3D view: map × colour; swatches: canvas "multiply"). Runs along the picture's height and repeats at its
// edges. One tile is GRAIN_MM of board: [across, along the grain].
export const GRAIN_MM = [300, 900];
const W = 512, H = 1024, TAU = Math.PI * 2;
const cache = new Map();

/** A canvas with one tile of grain ("oak", "pine", "walnut", "fine", "sawn", "wild", "concrete" or "weave"), drawn once per kind. */
export function grainCanvas(kind) {
  if (cache.has(kind)) return cache.get(kind);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  let seed = { oak: 11, pine: 23, walnut: 37, fine: 53, sawn: 71, wild: 83, concrete: 97, weave: 101 }[kind] || 7;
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
  // a knot with the rings bent round it
  const knot = (kx, ky, r, alpha) => {
    for (const dy of [-H, 0, H]) {
      for (let i = 6; i >= 1; i--) { x.strokeStyle = `rgba(48,26,10,${alpha * (0.2 + 0.4 / i)})`; x.lineWidth = R(1, 2.2); x.beginPath(); x.ellipse(kx, ky + dy, r + i * 4.5, (r + i * 4.5) * 2.1, 0, 0, TAU); x.stroke(); }
      const g = x.createRadialGradient(kx, ky + dy, 0, kx, ky + dy, r * 1.5);
      g.addColorStop(0, `rgba(30,14,4,${alpha})`); g.addColorStop(1, 'rgba(48,26,10,0)');
      x.fillStyle = g; x.beginPath(); x.ellipse(kx, ky + dy, r * 1.2, r * 1.5, 0, 0, TAU); x.fill();
    }
  };
  // soft spots, lighter and darker, that meet at the edges
  const flat = GRAIN_MM[0] / W / (GRAIN_MM[1] / H); // a round spot on the board is this flat in the picture
  const clouds = (n, size, alpha) => {
    for (let i = 0; i < n; i++) {
      const cx = R(0, W), cy = R(0, H), r = R(size / 3, size), a = R(alpha / 4, alpha), rgb = rnd() < 0.62 ? '30,32,34' : '255,255,255';
      for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) {
        const g = x.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
        x.save(); x.translate(cx + dx, cy + dy); x.scale(1, flat); x.fillStyle = g; x.fillRect(-r, -r, 2 * r, 2 * r); x.restore();
      }
    }
  };
  if (kind === 'sawn') { // the rough saw leaves short marks across the grain
    lines(22, 22, 0.09, 8); lines(80, 4, 0.2, 4); arches(W * 0.55, H * 0.45, 7, 11, H * 0.4, 0.15);
    for (let i = 0; i < 5200; i++) { const y = R(0, H), x0 = R(0, W), l = R(4, 22); x.fillStyle = `rgba(48,26,10,${R(0.04, 0.2)})`; x.fillRect(x0, y, l, 1); if (x0 + l > W) x.fillRect(x0 - W, y, l, 1); }
  } else if (kind === 'wild') {
    lines(26, 26, 0.1, 16); lines(80, 4, 0.2, 12); arches(W * 0.34, H * 0.42, 15, 9, H * 0.46, 0.34); arches(W * 0.86, H * 0.9, 8, 8, H * 0.3, 0.26); pores(700, 80, 0.36);
    knot(W * 0.66, H * 0.2, 19, 0.85); knot(W * 0.2, H * 0.78, 14, 0.8); knot(W * 0.84, H * 0.62, 8, 0.75); knot(W * 0.5, H * 0.9, 6, 0.7);
    for (let i = 0; i < 9; i++) { const y = R(0, H * 0.75); line(R(0, W), 4, 1, R(0, TAU), R(1.6, 3.6), 0.6, y, y + R(70, 230)); } // cracks
  } else if (kind === 'concrete') {
    clouds(60, 150, 0.05); clouds(420, 60, 0.06); clouds(1400, 15, 0.11);
    for (let i = 0; i < 90; i++) { // trowel marks: short pale and dark curves in all directions
      x.strokeStyle = rnd() < 0.6 ? `rgba(255,255,255,${R(0.08, 0.34)})` : `rgba(30,32,34,${R(0.04, 0.14)})`; x.lineWidth = R(0.6, 1.8);
      const a = R(0, TAU), r = R(14, 80); x.beginPath(); x.ellipse(R(80, W - 80), R(60, H - 60), r, r * flat, 0, a, a + R(0.4, 1.8)); x.stroke();
    }
    for (let i = 0; i < 500; i++) { x.fillStyle = `rgba(30,32,34,${R(0.05, 0.24)})`; x.beginPath(); x.arc(R(2, W - 2), R(2, H - 2), R(0.5, 1.7), 0, TAU); x.fill(); }
  } else if (kind === 'weave') { // threads over and under
    for (let j = 0; j < H; j += 4) for (let i = 0; i < W; i += 4) { const up = ((i + j) / 4) % 2; x.fillStyle = `rgba(20,20,22,${up ? R(0.02, 0.12) : R(0.16, 0.34)})`; x.fillRect(i, j, 4, 4); }
  } else if (kind === 'oak') { lines(46, 5, 0.13, 7); arches(W * 0.42, H * 0.5, 9, 11, H * 0.46, 0.17); pores(420, 60, 0.3); }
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
