// The way a board travels to its place, measured as it is drawn (web/src/viewer/trips.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { poseOnWay, depth, cuts, clearWay, wallBox } from '../web/src/viewer/trips.js';

const V = (...a) => new THREE.Vector3(...a), Q = (x = 0, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
const wall = (p, size, q = Q()) => wallBox({ P: p, Q: q }, size);
const SIDES = [V(0, 1, 0), V(0, 0, 1), V(0, 0, -1), V(1, 0, 0), V(-1, 0, 0)];

test('how deep two boxes are in each other, turned ones too', () => {
  assert.equal(depth(wall(V(0, 0, 0), [100, 100, 100]), wall(V(200, 0, 0), [100, 100, 100])), 0);
  assert.ok(Math.abs(depth(wall(V(0, 0, 0), [100, 100, 100]), wall(V(90, 0, 0), [100, 100, 100])) - 10) < 1e-6);
  assert.equal(depth(wall(V(0, 0, 0), [100, 100, 100]), wall(V(105, 105, 0), [100, 100, 100], Q(0, 0, Math.PI / 4))), 0); // their upright boxes would overlap
});

test('every way starts where the board lay and ends in its place', () => {
  const prev = { P: V(0, 10, 900), Q: Q(Math.PI / 2) };
  for (const x of [{}, { slide: V(0, 400, 0) }, { slide: V(0, 400, 0), via: V(300, 400, 0), lift: 500 }, { carry: 800, turn: [0.25, 0.75] }]) {
    const k = { P: V(0, 100, 0), Q: Q(), ...x }, P = V(), q = Q();
    poseOnWay(P, q, prev, k, 0, 260); assert.ok(P.distanceTo(prev.P) < 1e-6 && q.angleTo(prev.Q) < 1e-6, JSON.stringify(x));
    poseOnWay(P, q, prev, k, 1, 260); assert.ok(P.distanceTo(k.P) < 1e-6 && q.angleTo(k.Q) < 1e-6, JSON.stringify(x));
  }
});

test('a way through a board already there is mended, and one that is clear is left alone', () => {
  const size = [600, 16, 300], tall = [wall(V(0, 500, 400), [800, 1000, 16])]; // a panel stands between the board and its place
  const m = () => [{ prev: { P: V(0, 8, 900), Q: Q() }, k: { P: V(0, 100, 0), Q: Q() }, size, arc: 260 }];
  const bad = m();
  assert.equal(cuts(bad, tall), true);
  assert.equal(clearWay(bad, tall, SIDES), true);
  assert.equal(cuts(bad, tall), false);
  const good = m(), before = JSON.stringify(good[0].k);
  assert.equal(clearWay(good, [wall(V(3000, 500, 400), [800, 1000, 16])], SIDES), false);
  assert.equal(JSON.stringify(good[0].k), before);
});
