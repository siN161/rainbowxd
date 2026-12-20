// Turning one order of a list into another by moving single entries, the way
// Letterboxd's list editor records a drag: "take the entry at position a, put it at b".

/** Most moves handed over in one go; far above any real list. */
export const MAX_MOVES = 20_000;

/**
 * The moves that turn `from` into `to`. Both must hold the same ids. A move [a, b] takes
 * the entry at index a out and puts it back at index b (counted after taking it out).
 * @returns {[number, number][]}
 */
export function movesBetween(from, to) {
  if (from.length !== to.length) throw new Error('lists differ in length');
  const work = from.slice(), moves = [];
  for (let i = 0; i < to.length; i++) {
    if (work[i] === to[i]) continue;
    const at = work.indexOf(to[i], i + 1);
    if (at < 0) throw new Error('lists differ in content');
    work.splice(i, 0, work.splice(at, 1)[0]);
    moves.push([at, i]);
  }
  return moves;
}

/** Applies such moves to a list; what the editor does with them. */
export function applyIndexMoves(list, moves) {
  const out = list.slice();
  for (const [a, b] of moves) out.splice(b, 0, out.splice(a, 1)[0]);
  return out;
}

/** Checks moves that came from somewhere else: whole numbers inside a list of `count` entries. */
export function validMoves(moves, count) {
  const inside = (n) => Number.isInteger(n) && n >= 0 && n < count;
  return Array.isArray(moves) && moves.length > 0 && moves.length <= MAX_MOVES && Number.isInteger(count)
    && moves.every((m) => Array.isArray(m) && m.length === 2 && inside(m[0]) && inside(m[1]) && m[0] !== m[1]);
}
