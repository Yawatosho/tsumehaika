export const GOAL = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

export function sameBooks(left, right) {
  return left.length === right.length && left.every((book, index) => book === right[index]);
}

export function applyMove(books, from, count, to) {
  if ((count !== 1 && count !== 2) || !Number.isInteger(from) || !Number.isInteger(to)
    || from < 0 || to < 0 || from > books.length - count || to > books.length - count || from === to) {
    return null;
  }
  const next = [...books];
  const moved = next.splice(from, count);
  next.splice(to, 0, ...moved);
  return next;
}

export function selectBook(selection, index) {
  if (selection.includes(index)) return selection.filter(book => book !== index);
  if (selection.length === 1 && Math.abs(selection[0] - index) === 1) {
    return [selection[0], index].sort((a, b) => a - b);
  }
  return [index];
}

// Markers use gaps in the displayed row. Moves use indices in the shortened row.
export function insertionGaps(length, from, count) {
  const gaps = new Map();
  for (let gap = 0; gap <= length; gap++) {
    if (gap < from) gaps.set(gap, gap);
    if (gap > from + count) gaps.set(gap, gap - count);
  }
  return gaps;
}

export class Game {
  constructor(initial, saved, moveLimit = Infinity) {
    this.initial = [...initial];
    this.moveLimit = moveLimit;
    this.reset();
    if (!Array.isArray(saved?.moves) || !Number.isInteger(saved.cursor)
      || saved.cursor < 0 || saved.cursor > saved.moves.length) return;
    // Replay past attempts as saved, including moves made before the limit was enforced.
    for (const move of saved.moves) {
      if (!Array.isArray(move) || this.complete || !this.#applyMove(...move)) {
        this.reset();
        return;
      }
    }
    this.cursor = saved.cursor;
  }

  get books() { return this.states[this.cursor]; }
  get complete() { return sameBooks(this.books, GOAL); }
  get canMove() { return this.cursor < this.moveLimit && !this.complete; }
  get canRedo() { return this.cursor < Math.min(this.moves.length, this.moveLimit); }

  move(from, count, to) {
    return this.canMove && this.#applyMove(from, count, to);
  }

  #applyMove(from, count, to) {
    const next = applyMove(this.books, from, count, to);
    if (!next) return false;
    this.moves.splice(this.cursor, this.moves.length - this.cursor, [from, count, to]);
    this.cursor++;
    this.states.splice(this.cursor, this.states.length - this.cursor, next);
    return true;
  }

  step(delta) {
    if (delta === -1 && this.cursor > 0) this.cursor--;
    else if (delta === 1 && this.canRedo) this.cursor++;
    else return false;
    return true;
  }

  reset() {
    this.moves = [];
    this.states = [this.initial];
    this.cursor = 0;
  }

  snapshot() {
    return { moves: this.moves.map(move => [...move]), cursor: this.cursor };
  }
}
