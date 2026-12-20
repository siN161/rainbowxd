import test from 'node:test';
import assert from 'node:assert/strict';
import { movesBetween, applyIndexMoves, validMoves } from '../src/shared/reorder.js';

test('the moves turn one order into the other', () => {
  const from = ['a', 'b', 'c', 'd', 'e'];
  for (const to of [['e', 'd', 'c', 'b', 'a'], ['a', 'b', 'c', 'd', 'e'], ['b', 'a', 'c', 'e', 'd'], ['c', 'a', 'b', 'd', 'e']]) {
    const moves = movesBetween(from, to);
    assert.deepEqual(applyIndexMoves(from, moves), to);
    assert.ok(moves.length < from.length);
  }
  assert.deepEqual(movesBetween(from, from), []);
  assert.deepEqual(movesBetween(from, ['c', 'a', 'b', 'd', 'e']), [[2, 0]]); // one drag is one move
});

test('a film that is in the list twice is handled by position', () => {
  const from = ['x', 'a', 'x#2', 'b'], to = ['b', 'x#2', 'a', 'x'];
  assert.deepEqual(applyIndexMoves(from, movesBetween(from, to)), to);
});

test('a large shuffled list', () => {
  const from = Array.from({ length: 600 }, (_, i) => `f${i}`);
  const to = from.slice().sort((a, b) => ((Number(a.slice(1)) * 7919) % 601) - ((Number(b.slice(1)) * 7919) % 601));
  const moves = movesBetween(from, to);
  assert.deepEqual(applyIndexMoves(from, moves), to);
  assert.ok(validMoves(moves, from.length));
});

test('lists that do not hold the same entries are refused', () => {
  assert.throws(() => movesBetween(['a', 'b'], ['a']));
  assert.throws(() => movesBetween(['a', 'b'], ['a', 'c']));
});

test('moves from outside are checked', () => {
  assert.ok(validMoves([[3, 0], [2, 1]], 4));
  for (const bad of [[], [[4, 0]], [[1, 1]], [[-1, 0]], [[1.5, 0]], [['1', 0]], [[1, 0, 2]], 'x', null]) {
    assert.equal(validMoves(bad, 4), false, JSON.stringify(bad));
  }
});
