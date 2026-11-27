import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

export async function serveSite(root, prefix = '/') {
  const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.mp3': 'audio/mpeg' };
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (!pathname.startsWith(prefix)) throw new Error('Outside site');
      let path = resolve(root, pathname.slice(prefix.length) || 'index.html');
      if (!path.startsWith(resolve(root) + sep)) throw new Error('Outside site');
      if ((await stat(path)).isDirectory()) path = resolve(path, 'index.html');
      if (!types[extname(path)]) throw new Error('Unknown type');
      const body = await readFile(path);
      response.writeHead(200, { 'Content-Type': types[extname(path)] });
      response.end(body);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise((ready, reject) => server.once('error', reject).listen(0, '127.0.0.1', ready));
  return {
    base: `http://127.0.0.1:${server.address().port}${prefix}`,
    close: () => new Promise(done => { server.closeAllConnections(); server.close(done); }),
  };
}
