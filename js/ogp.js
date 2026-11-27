import { dateLabel } from './daily.js';
import { moveTitle, numberOf } from './problems.js';

export const OGP_VERSION = '1';
export const SITE_URL = 'https://yawatosho.github.io/tsumehaika/';
export const RULE_DESCRIPTION = 'ラベル上段の番号を小さい順に。1手で1冊、または隣り合う2冊を好きな位置へ。2冊の順序はそのまま。';

export function puzzleMetadata(puzzle, date = null, base = SITE_URL) {
  const label = date ? `今日の一問 ${dateLabel(date)}` : `第${numberOf(puzzle)}問`;
  const path = date ? `daily/${date}/` : `play/${puzzle.id}/`;
  const title = `${label}・${moveTitle(puzzle.min_moves)}｜ツメハイカ`;
  return {
    title, description: `${moveTitle(puzzle.min_moves)}。${RULE_DESCRIPTION}`,
    url: new URL(path, base).href,
    image: new URL(`assets/ogp/${path.slice(0, -1)}.png?v=${OGP_VERSION}`, base).href,
    alt: `ツメハイカ ${label} ${moveTitle(puzzle.min_moves)}の初期配置。${RULE_DESCRIPTION}`,
  };
}

export function updateMetadata(metadata) {
  document.title = metadata.title;
  const set = (attribute, key, content) => {
    let element = document.head.querySelector(`meta[${attribute}="${key}"]`);
    if (!element) {
      element = document.createElement('meta');
      element.setAttribute(attribute, key);
      document.head.append(element);
    }
    element.content = content;
  };
  set('name', 'description', metadata.description);
  for (const [key, value] of Object.entries({
    title: metadata.title, description: metadata.description, url: metadata.url,
    image: metadata.image, 'image:alt': metadata.alt,
  })) set('property', `og:${key}`, value);
  for (const [key, value] of Object.entries({
    card: 'summary_large_image', title: metadata.title, description: metadata.description,
    image: metadata.image, 'image:alt': metadata.alt,
  })) set('name', `twitter:${key}`, value);
  let canonical = document.head.querySelector('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.append(canonical);
  }
  canonical.href = metadata.url;
}
