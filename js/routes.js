// The module URL stays rooted at the app even after history changes its pathname.
export const APP_BASE = new URL('../', import.meta.url);

export function readRoute(href, base = APP_BASE) {
  const url = new URL(href);
  if (url.hash.startsWith('#/')) return url.hash.slice(2).split('/');
  const root = new URL(base).pathname;
  if (!url.pathname.startsWith(root)) return [];
  return url.pathname.slice(root.length).replace(/(?:^|\/)index\.html$/, '').replace(/\/$/, '').split('/');
}

export function routeURL(parts, base = APP_BASE) {
  const [page, key, level] = parts;
  if ((page === 'play' && /^SP-[1-9]\d{3,}$/.test(key))
    || (page === 'daily' && /^\d{4}-\d{2}-\d{2}$/.test(key))) {
    const url = new URL(`${page}/${key}/`, base);
    if (level === 'solution' && page === 'daily') url.hash = '#/daily/' + key + '/solution';
    return url;
  }
  const url = new URL(base);
  if (page) url.hash = '#/' + parts.join('/');
  return url;
}
