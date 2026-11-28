export function hintPresentation(puzzle, designs, level) {
  const step = puzzle.solution[0];
  if (level === 1) return {
    text: step.count === 1 ? '最初の一手では、1冊の本を移動します。' : '最初の一手では、隣り合う2冊の本を移動します。',
    preview: null,
  };
  const codes = step.moved.map(id => designs[id].code).join('と');
  const preview = { from_index: step.from_index, count: step.count };
  if (level === 2) return { text: `${codes}の本を${step.count === 2 ? '一緒に' : ''}移動します。`, preview };
  const remaining = puzzle.books.filter((_, index) => index < step.from_index || index >= step.from_index + step.count);
  const destination = step.to_index === 0 ? '列の左端' : step.to_index === remaining.length ? '列の右端'
    : `${designs[remaining[step.to_index]].code}の本の左側`;
  return { text: `${codes}の本を、${destination}に移動します。`, preview: { ...preview, to_index: step.to_index } };
}
