import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { webFiles } from '../../infra/web-files.mjs';

const API = 'https://api.example.com';
const site = (t, files) => {
  const dir = mkdtempSync(join(tmpdir(), 'web-'));
  t.after(() => rmSync(dir, { recursive: true }));
  mkdirSync(join(dir, 'img'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
};
const page = {
  'index.html': '<h1>Kal School Hai?</h1>',
  'app.js': "import './config.js';",
  'config.js': "const LOCAL_MOCK = 'http://127.0.0.1:4174';\nconst DEPLOYED = '';\n",
};

test('only website files are uploaded', (t) => {
  const { files, skipped } = webFiles(site(t, {
    ...page, 'img/logo.svg': '<svg/>', 'serve.mjs': '', 'view.test.mjs': '', 'old.test.js': '', '.gitkeep': '',
  }), API);
  assert.deepEqual(files.map((f) => Object.keys(f)), files.map(() => ['name', 'body']));
  assert.deepEqual(files.map((f) => f.name).sort(), ['app.js', 'config.js', 'img/logo.svg', 'index.html']);
  assert.deepEqual(skipped, ['.gitkeep', 'old.test.js', 'serve.mjs', 'view.test.mjs']);
});

test('the hosted page gets the live API address and keeps its local one', (t) => {
  const { files } = webFiles(site(t, page), API);
  const config = files.find((f) => f.name === 'config.js').body.toString();
  assert.equal(config, `const LOCAL_MOCK = 'http://127.0.0.1:4174';\nconst DEPLOYED = '${API}';\n`);
});

test('a page that cannot work is refused before anything is uploaded', (t) => {
  assert.throws(() => webFiles(site(t, { ...page, 'config.js': 'export {};' }), API), /DEPLOYED/);
  assert.throws(() => webFiles(site(t, { 'config.js': page['config.js'] }), API), /index\.html/);
  for (const bad of [undefined, 'http://api.example.com', "https://x.com';alert(1)//"]) {
    assert.throws(() => webFiles(site(t, page), bad), /API address/);
  }
});
