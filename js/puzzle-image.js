import { dateLabel } from './daily.js?v=23';
import { DIFFICULTIES, moveTitle, numberOf } from './problems.js?v=28';

export function savePuzzleImage({ puzzle, day, game, designs, supportMode = false }) {
  const width = 600;
  const height = 380;
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable');
  ctx.scale(2, 2);
  ctx.textBaseline = 'top';

  const styles = getComputedStyle(document.documentElement);
  const token = name => styles.getPropertyValue(`--${name}`).trim();
  const color = name => token(`color-${name}`);
  const text = color('text');
  const muted = color('muted');
  const surface = color('surface');

  function rectangle(x, y, w, h, radius, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();
  }

  function write(value, x, y, size, weight, fill = text, family = 'font') {
    ctx.fillStyle = fill;
    ctx.font = `${weight} ${size}px ${token(family)}`;
    ctx.fillText(value, x, y);
  }

  ctx.fillStyle = color('bg');
  ctx.fillRect(0, 0, width, height);
  rectangle(24, 26, 5, 12, 1, color('coral'));
  rectangle(31, 20, 5, 18, 1, color('blue'));
  rectangle(38, 23, 5, 15, 1, color('yellow'));
  write('ツメハイカ', 50, 18, 18, 800);

  const meta = day ? `今日の一問  ${dateLabel(day.date)}` : `第${numberOf(puzzle)}問  ${DIFFICULTIES[puzzle.relative_difficulty]}`;
  write(meta, 24, 59, 14, 500, muted);
  write(moveTitle(puzzle.min_moves), 24, 83, 32, 750);
  rectangle(478, 55, 98, 63, 12, surface);
  ctx.textAlign = 'center';
  write('手数', 527, 64, 12, 500, muted);
  write(`${game.cursor} / ${puzzle.min_moves}`, 527, 84, 21, 700, text, 'digits');
  ctx.textAlign = 'left';

  rectangle(24, 137, 552, 219, 16, surface);
  write('上段の数字を小さい順に', 42, 153, 19, 700);
  write(`1手で1冊または隣り合う2冊を移動。${supportMode ? '（サポート表示）' : ''}`, 42, 180, 13, 500, muted);

  const baseline = 332;
  ctx.textAlign = 'center';
  game.books.forEach((id, index) => {
    const book = designs[id];
    const x = 42 + index * 52;
    const spineHeight = 116 * book.height / 100;
    rectangle(x, baseline - spineHeight, 48, spineHeight, 4, color(book.color));
    if (supportMode) {
      rectangle(x + 2, baseline - 39, 44, 29, 2, surface);
      write(book.code, x + 24, baseline - 36, 18, 600, text, 'digits');
    } else {
      rectangle(x + 2, baseline - 51, 44, 41, 2, surface);
      rectangle(x + 2, baseline - 33, 44, 1, 0, color('indicator'));
      rectangle(x + 2, baseline - 20, 44, 1, 0, color('indicator'));
      write(book.code, x + 24, baseline - 49, 14, 500, text, 'digits');
      write(book.letter, x + 24, baseline - 31, 10, 500, text, 'digits');
    }
  });
  rectangle(40, baseline + 3, 520, 3, 1, color('shelf'));

  const download = document.createElement('a');
  download.href = canvas.toDataURL('image/png');
  download.download = `tsume-haika-${day?.date ?? puzzle.id}-${game.cursor}${supportMode ? '-support' : ''}.png`;
  download.hidden = true;
  document.body.append(download);
  download.click();
  download.remove();
}
