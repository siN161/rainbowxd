// Posters placed by hand. A move is remembered as "this poster sits between these two",
// not as a position number, so it can be applied again after the list was sorted anew.

/**
 * Describes where `id` sits in `order` right now.
 * @returns {{id: string, prev: string|null, next: string|null}}
 */
export function describeMove(order, id) {
  const at = order.indexOf(id);
  return { id, prev: order[at - 1] ?? null, next: order[at + 1] ?? null };
}

/**
 * Describes where a run of posters that were moved together sits in `order`. Each one
 * follows the one before it, and all of them sit in front of the first poster after the run.
 * @param {string[]} ids  neighbours in `order`, in that order
 */
export function describeGroup(order, ids) {
  const first = order.indexOf(ids[0]);
  const after = order[first + ids.length] ?? null;
  return ids.map((id, i) => ({ id, prev: order[first + i - 1] ?? null, next: after }));
}

/**
 * Takes the posters `ids` out of `order` and puts them back as one run, before or
 * after `target` (which must not be one of them). They keep their order among themselves.
 */
export function moveGroup(order, ids, target, after) {
  const picked = new Set(ids);
  const group = order.filter((id) => picked.has(id));
  const rest = order.filter((id) => !picked.has(id));
  const at = rest.indexOf(target);
  if (at < 0 || !group.length) return { order: order.slice(), group: [] };
  rest.splice(at + (after ? 1 : 0), 0, ...group);
  return { order: rest, group };
}

/**
 * Adds a move. Earlier moves of the same poster are kept: later moves may refer to where
 * it stood in between, and undo steps back through them one at a time.
 */
export function addMove(moves, move) {
  return [...moves, move];
}

/** Keeps only well-formed steps (lists of moves), e.g. when reading them back from storage. */
export function cleanSteps(raw) {
  if (!Array.isArray(raw)) return [];
  const text = (v) => typeof v === 'string' && v.length < 200;
  const ok = (m) => m && text(m.id) && (m.prev === null || text(m.prev)) && (m.next === null || text(m.next));
  return raw
    .filter((step) => Array.isArray(step) && step.length > 0 && step.every(ok))
    .map((step) => step.map((m) => ({ id: m.id, prev: m.prev, next: m.next })));
}

/**
 * Applies the moves to a freshly sorted list, oldest first. Each poster goes right after
 * its former left neighbour; if that one is gone, right before its former right neighbour.
 */
export function applyMoves(base, moves) {
  const order = base.slice();
  for (const move of moves) {
    const from = order.indexOf(move.id);
    if (from < 0) continue;
    order.splice(from, 1);
    const prevAt = move.prev === null ? -1 : order.indexOf(move.prev);
    const nextAt = move.next === null ? -1 : order.indexOf(move.next);
    if (prevAt >= 0) order.splice(prevAt + 1, 0, move.id);
    else if (nextAt >= 0) order.splice(nextAt, 0, move.id);
    else if (move.prev === null) order.unshift(move.id);
    else order.push(move.id);
  }
  return order;
}

/** The same moves for a list that was turned around: left and right neighbour swap. */
export function mirrorMoves(moves) {
  return moves.map((m) => ({ id: m.id, prev: m.next, next: m.prev }));
}

/** The steps without the moves of the posters `ids`; steps that end up empty are dropped. */
export function withoutPosters(steps, ids) {
  const gone = new Set(ids);
  return steps.map((step) => step.filter((move) => !gone.has(move.id))).filter((step) => step.length > 0);
}
