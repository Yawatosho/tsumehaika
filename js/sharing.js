import { dateLabel } from './daily.js?v=33';
import { numberOf } from './problems.js?v=28';
import { APP_BASE, routeURL } from './routes.js?v=1';

export function problemShare(puzzle, day = null, base = APP_BASE) {
  const heading = day ? `ツメハイカ　今日の一問\n${dateLabel(day.date)}` : `ツメハイカ　第${numberOf(puzzle)}問`;
  return {
    text: `${heading}\n\nこの配置、${puzzle.min_moves}手で並べられますか？\n\n#ツメハイカ`,
    url: routeURL(day ? ['daily', day.date] : ['play', puzzle.id], base).href,
  };
}

export function xIntentURL(share) {
  return `https://twitter.com/intent/tweet?${new URLSearchParams(share)}`;
}
