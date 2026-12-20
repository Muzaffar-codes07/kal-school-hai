import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { applySeason, seasonFor } from './season.js';

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
const lum = hex => {
  const [r, g, b] = hex.match(/\w\w/g).map(x => parseInt(x, 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const seasonBlock = css.slice(css.indexOf('/* Season-based look (#62)'), css.indexOf('/* Map of the school'));

test('the season comes from the plan day and the school area', () => {
  assert.equal(seasonFor('2026-01-21'), 'winter');
  assert.equal(seasonFor('2026-05-10'), 'summer');
  assert.equal(seasonFor('2026-08-01'), 'monsoon');
  assert.equal(seasonFor('not a day'), null);
  assert.equal(seasonFor('2026-01-21', 'somewhere-else'), null);
  const root = { dataset: {} };
  applySeason('2026-01-21', root);
  assert.equal(root.dataset.season, 'winter');
  applySeason('2026-05-10', root); // no summer look yet: the plain page
  assert.equal(root.dataset.season, undefined);
});

test('every winter background keeps text and links at AA contrast, light and dark', () => {
  const backgrounds = [...seasonBlock.matchAll(/#[0-9a-f]{6}/gi)].map(m => m[0]);
  assert.ok(backgrounds.length >= 4);
  const [lightBg, darkBg] = [backgrounds.slice(0, 2), backgrounds.slice(2)];
  for (const bg of lightBg) for (const ink of ['#121212', '#545454', '#1f5fd6']) assert.ok(ratio(ink, bg) >= 4.5, `${ink} on ${bg}`);
  for (const bg of darkBg) for (const ink of ['#f3f3f1', '#b9b9b4', '#8fb4ff']) assert.ok(ratio(ink, bg) >= 4.5, `${ink} on ${bg}`);
});

test('the season changes only the background: status stamps and text colours are the same', () => {
  for (const selector of ['.chip', '.badge', '.stamp', '--ink', '--link', '--hue', 'color:']) assert.ok(!seasonBlock.includes(selector), selector);
});

test('no part of the page asks for the device location', () => {
  for (const file of readdirSync(new URL('.', import.meta.url)).filter(f => f.endsWith('.js'))) {
    assert.ok(!readFileSync(new URL(file, import.meta.url), 'utf8').includes('geolocation'), file);
  }
});

test('a stamp has its own fill, so no season background shows through it (#62)', () => {
  const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
  const chip = css.match(/^\.chip \{[^}]*font-size[^}]*\}/m)?.[0] ?? '';
  assert.match(chip, /background: var\(--surface\)/);
  const season = css.slice(css.indexOf(":root[data-season='winter']"));
  assert.doesNotMatch(season.split('\n\n')[0], /--surface/, 'the season never changes the stamp fill');
});
