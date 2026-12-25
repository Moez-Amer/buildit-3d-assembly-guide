// The order in which the boards of one step go on, one at a time (web/src/order.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { orderBoards, grooved } from '../web/src/order.js';

const b = (key, min, max, pegs = []) => ({ key, min, max, pegs });
const flat = x => x.flat();

test('a shelf between two sides goes on before the second side it is pegged to', () => {
  const left = b('L', [0, 0, 0], [16, 700, 300]), right = b('R', [584, 0, 0], [600, 700, 300]);
  const shelf = b('S', [16, 300, 0], [584, 316, 300], [{ to: 'L', out: [0, 1] }, { to: 'R', out: [0, -1] }]);
  right.pegs = [{ to: 'S', out: [0, 1] }]; left.pegs = [{ to: 'S', out: [0, -1] }];
  const order = flat(orderBoards([left, right, shelf], []));
  assert.equal(order.length, 3);
  assert.ok(order.indexOf('S') < 2, `the shelf cannot go on last: ${order}`);
});

test('every board comes exactly once, and separate pieces stay apart', () => {
  const boards = [b('A1', [0, 0, 0], [16, 100, 300]), b('A2', [16, 0, 0], [300, 16, 300]), b('B1', [2000, 0, 0], [2016, 100, 300]), b('B2', [2016, 0, 0], [2300, 16, 300])];
  const pieces = orderBoards(boards, []);
  assert.equal(pieces.length, 2);
  assert.deepEqual(flat(pieces).sort(), ['A1', 'A2', 'B1', 'B2']);
  for (const p of pieces) assert.equal(new Set(p.map(k => k[0])).size, 1);
});

test('a thin panel that reaches into its neighbours lies in a groove; one that only touches them does not', () => {
  const side = [{ min: [0, 0, 0], max: [16, 700, 300] }];
  assert.equal(grooved({ min: [10, 0, 5], max: [590, 700, 8] }, side), 2);
  assert.equal(grooved({ min: [16, 0, 5], max: [590, 700, 8] }, side), -1);
});
