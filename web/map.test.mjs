import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { area, mapUrl, openUrl, provider } from './map.js';

const src = readFileSync(new URL('./map.js', import.meta.url), 'utf8');

test('the map shows only the public area: no pin, no home, no route', () => {
  assert.match(mapUrl(), /^https:\/\/www\.openstreetmap\.org\/export\/embed\.html\?bbox=77\.170%2C28\.583%2C77\.200%2C28\.606&layer=mapnik$/);
  assert.ok(!/marker|route|home|stop/i.test(mapUrl() + openUrl()));
  assert.equal(area.bbox.length, 4);
});

test('the provider is named and asked about before anything loads, and a refusal loads nothing', () => {
  const render = src.slice(src.indexOf('export function renderAreaMap'));
  // Only show() creates the iframe; the first thing drawn is the question that names the provider.
  assert.ok(render.indexOf("h('iframe'") > render.indexOf('const show'));
  assert.ok(render.indexOf("h('iframe'") < render.indexOf('const ask'));
  assert.match(render, /ask\(\);\s*return/);
  assert.match(src, /ask: `Showing the map loads it from \$\{provider\.name\}/);
  assert.match(src, /onclick: \(\) => \{ slot\.replaceChildren\(\); status\.textContent = words\.declined; \}/);
});

test('attribution goes with the map', () => {
  assert.equal(provider.attribution, '© OpenStreetMap contributors');
  assert.match(src.slice(src.indexOf('const show')), /attribution\(\)/);
});
