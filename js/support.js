export const SUPPORT_COLORS = Object.freeze(['mint', 'blue', 'yellow', 'coral', 'lavender', 'peach']);

// Ranks 0 and 11 are the virtual left and right ends of the shelf.
export function supportState(books) {
  const row = [0, ...books, 11];
  const links = row.slice(0, -1).map((rank, index) => row[index + 1] === rank + 1);
  const linkedBooks = new Set();
  links.forEach((correct, index) => {
    if (!correct) return;
    for (const rank of [row[index], row[index + 1]]) if (rank >= 1 && rank <= 10) linkedBooks.add(rank);
  });
  const groups = [];
  for (let start = 0; start < books.length;) {
    let end = start + 1;
    while (end < books.length && books[end] === books[end - 1] + 1) end++;
    if (end - start > 1 || start === 0 && books[start] === 1 || end === books.length && books[end - 1] === 10) {
      groups.push(books.slice(start, end));
    }
    start = end;
  }
  return { links, linkedBooks, groups, count: links.filter(Boolean).length };
}

export function displayBooks(books, designs, enabled) {
  if (!enabled) return designs;
  const { groups } = supportState(books);
  const colors = new Map();
  [...groups].sort((left, right) => left[0] - right[0]).forEach((group, index) => {
    group.forEach(rank => colors.set(rank, SUPPORT_COLORS[index % SUPPORT_COLORS.length]));
  });
  return designs.map((book, rank) => book ? {
    ...book, code: String(rank), letter: '', color: colors.get(rank) ?? 'book-muted',
  } : book);
}
