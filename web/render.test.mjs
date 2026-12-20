// replaceChildren() prints false, null and undefined as text, unlike h(), which drops them.
// So no direct argument may be a bare condition (`a && h(...)`, `a ? h(...) : null`): wrap the
// arguments as `...[ ... ].filter(Boolean)`. A ternary falling back to '' is fine. This has put "undefined" and "false" on screen before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('./', import.meta.url);
const sources = readdirSync(dir).filter(f => f.endsWith('.js'));

// The text of each argument passed directly to a replaceChildren( call, skipping strings,
// template literals and comments, with the line it starts on.
function callArgs(src, from) {
  const args = [];
  let depth = 0, start = from, i = from;
  const closers = { '(': ')', '[': ']', '{': '}' };
  const stack = [];
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i) + 2; continue; }
    if (c === "'" || c === '"') { i++; while (src[i] !== c) i += src[i] === '\\' ? 2 : 1; i++; continue; }
    if (c === '`') { // a template literal, with ${ } nesting
      i++;
      while (src[i] !== '`') {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '$' && src[i + 1] === '{') { let d = 1; i += 2; while (d) { if (src[i] === '{') d++; else if (src[i] === '}') d--; i++; } continue; }
        i++;
      }
      i++; continue;
    }
    if (closers[c]) { stack.push(closers[c]); i++; continue; }
    if (c === ')' || c === ']' || c === '}') {
      assert.equal(c, stack.pop(), `unbalanced ${c} at offset ${i}`);
      i++;
      if (stack.length === 0) { args.push(src.slice(start, i - 1)); return args; }
      continue;
    }
    if (c === ',' && stack.length === 1) { args.push(src.slice(start, i)); start = i + 1; }
    i++;
  }
  throw new Error(`no closing parenthesis for the call at offset ${from}`);
}

// The parts of an argument outside any brackets, strings and templates are what matters.
const topLevel = arg => {
  let out = '', d = 0;
  for (let i = 0; i < arg.length; i++) {
    const c = arg[i];
    if (c === "'" || c === '"' || c === '`') { const q = c; i++; while (i < arg.length && arg[i] !== q) i += arg[i] === '\\' ? 2 : 1; continue; }
    if ('([{'.includes(c)) d++;
    else if (')]}'.includes(c)) d--;
    else if (d === 0) out += c;
  }
  return out;
};

test('no replaceChildren() call can print false, null or undefined', () => {
  const problems = [];
  let calls = 0;
  for (const file of sources) {
    const src = readFileSync(new URL(file, dir), 'utf8');
    for (const match of src.matchAll(/\.replaceChildren\(/g)) {
      calls++;
      const at = match.index + match[0].length - 1;
      const line = src.slice(0, at).split('\n').length;
      const args = callArgs(src, at).map(a => a.trim()).filter(Boolean);
      for (const arg of args) {
        if (arg.startsWith('...')) {
          // A spread array must be filtered; a spread of a call (a helper's list) is the helper's job.
          if (arg.startsWith('...[') && !/\]\s*\.filter\(Boolean\)$/.test(arg)) problems.push(`${file}:${line} spreads an unfiltered array`);
          continue;
        }
        const bare = topLevel(arg);
        // `a && x` and `a || x` can pass false or null; a ternary only if a branch is one of them.
        const risky = /&&|\|\|/.test(bare) || (bare.includes('?') && /[?:]\s*(null|undefined|false)\b/.test(bare));
        if (risky) problems.push(`${file}:${line} passes a condition directly: ${arg.split('\n')[0].slice(0, 70)}`);
      }
    }
  }
  assert.ok(calls > 20, `found only ${calls} calls; is the scanner reading the files?`);
  assert.deepEqual(problems, []);
});
