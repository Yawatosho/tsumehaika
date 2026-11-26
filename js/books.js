// Keep the hash, PRNG and draw order stable to preserve printed labels and bindings.
function randomFor(seed) {
  let hash = 2166136261;
  for (const letter of seed) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
  return () => {
    hash = (hash + 0x6D2B79F5) | 0;
    let mixed = Math.imul(hash ^ (hash >>> 15), hash | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const colors = ['coral', 'blue', 'yellow', 'mint'];

function colorsByRank(id, initial) {
  const random = randomFor(`colors:v2:${id}`);
  const extras = [...colors];
  const extra = extras.splice(Math.floor(random() * extras.length), 1)[0];
  const palette = [...colors, ...colors, extra, extras[Math.floor(random() * extras.length)]];

  let row;
  do {
    const pool = [...palette];
    row = initial.map(() => pool.splice(Math.floor(random() * pool.length), 1)[0]);
  } while (row.some((color, index) => color === row[index + 1] && color === row[index + 2])
    || row.slice(0, -7).some((_, index) => {
      const pattern = row.slice(index, index + 4);
      return new Set(pattern).size === 4 && pattern.every((color, offset) => color === row[index + 4 + offset]);
    }));

  const byRank = [];
  initial.forEach((rank, index) => { byRank[rank] = row[index]; });
  return byRank;
}

export function booksFor({ id, books }) {
  const numbers = randomFor(`classification:v1:${id}`);
  const letters = randomFor(`letters:v1:${id}`);
  const heights = randomFor(`heights:v1:${id}`);
  const codes = new Set();
  while (codes.size < 10) codes.add(Math.floor(numbers() * 1000));

  const palette = colorsByRank(id, books);
  return [null, ...[...codes].sort((a, b) => a - b).map((number, index) => ({
    code: String(number).padStart(3, '0'),
    letter: String.fromCharCode(65 + Math.floor(letters() * 26)),
    color: palette[index + 1],
    height: 86 + Math.floor(heights() * 15),
  }))];
}
