// Ranks 0 and 11 are the virtual left and right ends of the shelf.
export function supportState(books) {
  const row = [0, ...books, 11];
  const links = row.slice(0, -1).map((rank, index) => row[index + 1] === rank + 1);
  const linkedBooks = new Set();
  links.forEach((correct, index) => {
    if (!correct) return;
    for (const rank of [row[index], row[index + 1]]) if (rank >= 1 && rank <= 10) linkedBooks.add(rank);
  });
  return { links, linkedBooks, count: links.filter(Boolean).length };
}

export function displayBooks(books, designs, enabled) {
  if (!enabled) return designs;
  const { linkedBooks } = supportState(books);
  return designs.map((book, rank) => book ? {
    ...book, code: String(rank), color: linkedBooks.has(rank) ? book.color : 'book-muted',
  } : book);
}
