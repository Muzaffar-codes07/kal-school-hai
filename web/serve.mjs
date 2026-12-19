// Local static server for the parent screen. No dependencies.
// Usage: npm run web, then open http://127.0.0.1:4175 (start the mock first: npm run mock -- after).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const port = Number(process.env.PORT || 4175);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
};

createServer(async (req, res) => {
  let file;
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    file = normalize(join(root, path === '/' ? 'index.html' : path));
  } catch {
    return res.writeHead(400).end();
  }
  if (!file.startsWith(root) || !types[extname(file)] || file.includes('.test.')) return res.writeHead(404).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)], 'Cache-Control': 'no-store' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`Parent screen | http://127.0.0.1:${port}`));
