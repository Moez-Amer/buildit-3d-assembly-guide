// In which order the boards of one step go on, one at a time. Worked out from where they end up (their boxes in the pose
// of that step), the way a person would find it: take the finished step apart again and turn that round. A board can come
// off when it has a free way out, nothing stands on it, and it does not leave other boards loose.
// The manual's own order decides between boards that could all come off.
const near = (a, b, mm) => [0, 1, 2].every(i => a.min[i] - mm < b.max[i] && b.min[i] - mm < a.max[i]);
const deep = (a, b, mm) => [0, 1, 2].every(i => Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]) > mm);
const size = b => [0, 1, 2].reduce((v, i) => v * (b.max[i] - b.min[i]), 1);
const WAYS = [[2, 1], [1, 1], [2, -1], [0, 1], [0, -1]]; // out to the front, up, back and the sides; never through the floor

/** The axis a thin board (a back panel, a drawer bottom) cannot move along: it sits in the grooves of a board it reaches
 *  into, so it only slides along its own plane. -1: free. */
export function grooved(a, walls) {
  const d = [0, 1, 2].map(i => a.max[i] - a.min[i]), t = d.indexOf(Math.min(...d));
  return d[t] <= 10 && walls.some(w => deep(a, w, 1.5)) ? t : -1;
}

// can a leave along one of the ways, for its own length and a hand's width, without passing through a wall? Pegs decide
// the way where there are any: a rail with dowels in both ends cannot leave from between two boards
function wayOut(a, walls) {
  const rest = walls.filter(w => !deep(a, w, 2)), groove = grooved(a, walls); // an overlap in the guide is not a wall
  const pegs = (a.pegs || []).filter(p => walls.some(w => w.key === p.to)).map(p => p.out);
  const ways = pegs.length ? [pegs[0]] : WAYS;
  return ways.some(([i, s]) => {
    if (i === groove || pegs.some(([j, t]) => j !== i || t !== s)) return false;
    const min = [...a.min], max = [...a.max], by = a.max[i] - a.min[i] + 60;
    if (s > 0) max[i] += by; else min[i] -= by;
    return !rest.some(w => deep({ min, max }, w, 2));
  });
}

/** Boards that touch each other, directly or through others: [[index]] in order of their first board. */
function islands(boxes) {
  const id = boxes.map((_, i) => i), root = i => { while (id[i] !== i) i = id[i]; return i; };
  boxes.forEach((a, i) => { for (let j = 0; j < i; j++) if (near(a, boxes[j], 3)) { const [x, y] = [root(i), root(j)].sort((p, q) => p - q); id[y] = x; } });
  const out = new Map();
  boxes.forEach((_, i) => { const r = root(i); if (!out.has(r)) out.set(r, []); out.get(r).push(i); });
  return [...out.values()];
}

/**
 * movers: [{key, min: [x,y,z], max: [x,y,z], pegs?: [{to: key of the board a dowel or
 * cam screw joins it to, out: [axis, sign] it leaves along}]}] in the manual's order; still: [{key, min, max}], the boards
 * already there. Returns [[key]]: one list per piece being built (two drawers built side by side are two
 * pieces, each finished before the next one starts), in the order the boards go on.
 */
export function orderBoards(movers, still = []) {
  const n = movers.length;
  const pieces = islands([...movers, ...still]).map(is => ({ mine: is.filter(i => i < n), walls: is.filter(i => i >= n).map(i => still[i - n]) })).filter(p => p.mine.length);
  return pieces.map(({ mine, walls }) => {
    const out = []; let left = [...mine];
    const loose = ids => islands([...ids.map(i => movers[i]), ...walls]).length;
    while (left.length) {
      const now = loose(left);
      let best = null;
      for (const i of left) {
        const a = movers[i], rest = left.filter(j => j !== i), others = rest.map(j => movers[j]);
        let cost = wayOut(a, [...others, ...walls]) ? 0 : 1e4;
        if (rest.length && loose(rest) > now) cost += 1e3;
        // another board of the step stands on it
        if (others.some(b => Math.abs(b.min[1] - a.max[1]) < 5 && [0, 2].every(k => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]) > 2))) cost += 100;
        // of the last two of a new piece, the larger one is what the other goes onto
        if (!walls.length && rest.length === 1 && size(a) > size(others[0]) * 1.2) cost += 10;
        cost -= i / n;
        if (!best || cost < best.cost) best = { cost, i };
      }
      out.unshift(movers[best.i].key); left = left.filter(j => j !== best.i);
    }
    return out;
  });
}
