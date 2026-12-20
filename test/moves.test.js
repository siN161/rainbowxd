import test from 'node:test';
import assert from 'node:assert/strict';
import { describeMove, addMove, applyMoves, mirrorMoves, describeGroup, moveGroup, cleanSteps, withoutPosters } from '../src/shared/moves.js';

const base = ['a', 'b', 'c', 'd', 'e', 'f'];
/** Moves `id` so that it follows `after` (or goes to the front), the way a drop does. */
function drop(order, id, after) {
  const next = order.filter((x) => x !== id);
  next.splice(after === null ? 0 : next.indexOf(after) + 1, 0, id);
  return next;
}

test('a move is replayed on the same list', () => {
  const moved = drop(base, 'e', 'a');
  const moves = addMove([], describeMove(moved, 'e'));
  assert.deepEqual(applyMoves(base, moves), ['a', 'e', 'b', 'c', 'd', 'f']);
});

test('moves survive a new sort: the poster stays with its neighbour', () => {
  const moves = addMove([], describeMove(drop(base, 'e', 'a'), 'e'));
  assert.deepEqual(applyMoves(['f', 'd', 'a', 'c', 'b', 'e'], moves), ['f', 'd', 'a', 'e', 'c', 'b']);
});

test('moves to the front and to the end', () => {
  const front = addMove([], describeMove(drop(base, 'd', null), 'd'));
  assert.deepEqual(applyMoves(base, front), ['d', 'a', 'b', 'c', 'e', 'f']);
  const end = addMove([], describeMove(drop(base, 'a', 'f'), 'a'));
  assert.deepEqual(applyMoves(base, end), ['b', 'c', 'd', 'e', 'f', 'a']);
});

test('several moves apply in order, also when a poster is moved twice', () => {
  let order = base, moves = [];
  for (const [id, after] of [['f', 'a'], ['b', 'f'], ['f', 'd']]) {
    order = drop(order, id, after);
    moves = addMove(moves, describeMove(order, id));
  }
  assert.equal(moves.length, 3);
  assert.deepEqual(applyMoves(base, moves), order);
});

test('undo is dropping the last move', () => {
  const first = addMove([], describeMove(drop(base, 'e', 'a'), 'e'));
  const afterFirst = applyMoves(base, first);
  const second = addMove(first, describeMove(drop(afterFirst, 'b', 'f'), 'b'));
  assert.deepEqual(applyMoves(base, second.slice(0, -1)), afterFirst);
  assert.deepEqual(applyMoves(base, []), base);
});

test('mirroring the list and the moves gives the mirrored result', () => {
  const moves = addMove([], describeMove(drop(base, 'e', 'a'), 'e'));
  const mirrored = applyMoves(base.slice().reverse(), mirrorMoves(moves));
  assert.deepEqual(mirrored, applyMoves(base, moves).reverse());
});

test('posters or neighbours that no longer exist do no harm', () => {
  assert.deepEqual(applyMoves(base, [{ id: 'zz', prev: 'a', next: 'b' }]), base);
  assert.deepEqual(applyMoves(base, [{ id: 'c', prev: 'gone', next: 'f' }]), ['a', 'b', 'd', 'e', 'c', 'f']);
  assert.deepEqual(applyMoves(base, [{ id: 'c', prev: 'gone', next: 'gone' }]), ['a', 'b', 'd', 'e', 'f', 'c']);
});

test('a run of posters moves as one block and is replayed as one', () => {
  const base = ['a', 'b', 'c', 'd', 'e', 'f'];
  const { order, group } = moveGroup(base, ['e', 'b'], 'd', true);
  assert.deepEqual(order, ['a', 'c', 'd', 'b', 'e', 'f']);
  assert.deepEqual(group, ['b', 'e']);
  const step = describeGroup(order, group);
  assert.deepEqual(applyMoves(base, step), order);
  // to the very front, where there is no left neighbour
  const front = moveGroup(base, ['c', 'd'], 'a', false);
  assert.deepEqual(front.order, ['c', 'd', 'a', 'b', 'e', 'f']);
  assert.deepEqual(applyMoves(base, describeGroup(front.order, front.group)), front.order);
});

test('a moved run survives turning the list around', () => {
  const base = ['a', 'b', 'c', 'd', 'e', 'f'];
  const { order, group } = moveGroup(base, ['b', 'c'], 'e', true);
  const step = describeGroup(order, group);
  assert.deepEqual(applyMoves(base.slice().reverse(), mirrorMoves(step)), order.slice().reverse());
});

test('a drop onto one of the moved posters changes nothing', () => {
  const base = ['a', 'b', 'c'];
  assert.deepEqual(moveGroup(base, ['b'], 'b', true), { order: base, group: [] });
});

test('stored steps are checked before use', () => {
  const good = [{ id: 'a', prev: null, next: 'b' }];
  assert.deepEqual(cleanSteps([good, 'x', [], [{ id: 5 }], [{ id: 'a', prev: 1, next: null }]]), [good]);
  assert.deepEqual(cleanSteps(null), []);
});

test('the moves of single posters can be taken out of the history', () => {
  const steps = [[{ id: 'a', prev: 'c', next: null }], [{ id: 'b', prev: 'd', next: 'e' }, { id: 'a', prev: 'b', next: 'e' }]];
  assert.deepEqual(withoutPosters(steps, ['a']), [[{ id: 'b', prev: 'd', next: 'e' }]]);
  assert.deepEqual(withoutPosters(steps, ['a', 'b']), []);
  assert.deepEqual(withoutPosters(steps, []), steps);
});
