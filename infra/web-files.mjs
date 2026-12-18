// Picks the files the hosted page needs and points the page at the live API.
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';

const WEBSITE = new Set(['.html', '.css', '.js', '.json', '.svg', '.png', '.jpg', '.ico', '.woff2']);
const DEPLOYED = /const DEPLOYED = '[^']*';/;

export function webFiles(dir, apiUrl) {
  if (!/^https:\/\/[a-z0-9.-]+$/.test(apiUrl ?? '')) throw new Error(`Not a usable API address: ${apiUrl}`);
  const files = [];
  const skipped = [];
  const found = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  for (const entry of found) {
    const path = join(entry.parentPath, entry.name);
    const name = path.slice(join(dir, '/').length).replaceAll('\\', '/');
    if (WEBSITE.has(extname(name)) && !name.includes('.test.')) files.push({ name, body: readFileSync(path) });
    else skipped.push(name);
  }
  if (!files.some((file) => file.name === 'index.html')) throw new Error(`No index.html in ${dir}`);
  const config = files.find((file) => file.name === 'config.js');
  if (!DEPLOYED.test(config?.body)) throw new Error('config.js has no DEPLOYED line to fill in');
  config.body = Buffer.from(config.body.toString().replace(DEPLOYED, `const DEPLOYED = '${apiUrl}';`));
  return { files, skipped: skipped.sort() };
}
