// index.html preloads every module app.js imports, directly or not, so a phone fetches them
// at once instead of one import level at a time; and it preloads nothing that isn't used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const dir = new URL('./', import.meta.url);
const read = file => readFileSync(new URL(file, dir), 'utf8');

// Static imports and re-exports of local modules, followed from app.js.
function reachable(entry) {
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    const src = read(file);
    for (const m of src.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+['"]\.\/([\w-]+\.js)['"]|^\s*import\s+['"]\.\/([\w-]+\.js)['"]/gm)) queue.push(m[1] ?? m[2]);
  }
  seen.delete(entry);
  return [...seen].sort();
}

test('index.html preloads exactly the modules app.js needs', () => {
  const html = read('index.html');
  const preloaded = [...html.matchAll(/<link rel="modulepreload" href="([\w-]+\.js)">/g)].map(m => m[1]).sort();
  assert.ok(html.includes('<script type="module" src="app.js"></script>'));
  assert.deepEqual(preloaded, reachable('app.js'));
  for (const file of preloaded) assert.ok(existsSync(new URL(file, dir)), file);
  assert.equal(new Set(preloaded).size, preloaded.length, 'no module preloaded twice');
});
