import { applyMove, GOAL, sameBooks } from './game.js';

export const DIFFICULTIES = { easy: '初級', normal: '中級', hard: '上級' };
const NUMERALS = ['', '一', '二', '三', '四', '五'];

export const chapterName = moves => `第${NUMERALS[moves - 1]}章`;
export const moveTitle = moves => `${NUMERALS[moves]}手詰め`;
export const numberOf = puzzle => String(Number(puzzle.id.slice(3)) - 1000).padStart(3, '0');

export function solutionStates(puzzle) {
  const states = [puzzle.books];
  for (const step of puzzle.solution) {
    const before = states.at(-1);
    const next = applyMove(before, step.from_index, step.count, step.to_index);
    if (!next || !sameBooks(before.slice(step.from_index, step.from_index + step.count), step.moved)
      || !sameBooks(next, step.state)) {
      throw new Error(`${puzzle.id} の解答手順が不正です。`);
    }
    states.push(next);
  }
  if (!sameBooks(states.at(-1), GOAL)) throw new Error(`${puzzle.id} の解答が完成していません。`);
  return states;
}

function loadBank({ puzzles }, idPattern, minimumMoves) {
  if (!Array.isArray(puzzles) || !puzzles.length) throw new Error('問題が見つかりません。');
  const byId = new Map();
  for (const puzzle of puzzles) {
    if (!idPattern.test(puzzle.id) || byId.has(puzzle.id)
      || !Array.isArray(puzzle.books) || !sameBooks([...puzzle.books].sort((a, b) => a - b), GOAL)
      || !Number.isInteger(puzzle.min_moves) || puzzle.min_moves < minimumMoves || puzzle.min_moves > 5
      || !Object.hasOwn(DIFFICULTIES, puzzle.relative_difficulty)
      || puzzle.optimal_paths !== 1 || puzzle.optimal_first_states !== 1
      || !Array.isArray(puzzle.solution) || puzzle.solution.length !== puzzle.min_moves) {
      throw new Error(`${puzzle.id ?? '問題'} のデータが不正です。`);
    }
    byId.set(puzzle.id, puzzle);
  }
  return { puzzles, byId };
}

export function catalogFrom(data) {
  const bank = loadBank(data, /^SP-[1-9]\d{3,}$/, 2);
  const chapters = new Map();
  for (const puzzle of bank.puzzles) {
    if (!chapters.has(puzzle.min_moves)) chapters.set(puzzle.min_moves, []);
    chapters.get(puzzle.min_moves).push(puzzle);
  }
  return { ...bank, chapters: new Map([...chapters].sort(([left], [right]) => left - right)) };
}

export function dailyBankFrom(data) {
  return loadBank(data, /^DAILY-\d{4,}$/, 3);
}
