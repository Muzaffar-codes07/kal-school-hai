// replaceChildren() prints false, null and undefined as text, unlike h(), which drops them.
// So no direct argument may be a bare condition (`a && h(...)`, `a ? h(...) : null`): wrap the
// arguments as `...[ ... ].filter(Boolean)`. A ternary falling back to '' is fine. This has put
// "undefined" and "false" on screen before. The scanner is checked on known cases first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const KEYWORDS = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await']);

// A small JavaScript lexer: just enough to find a call's arguments. Every loop stops at the end
// of the text with an error, so a mistake fails the test instead of hanging it.
function skipString(src, i) { // src[i] is ' or "
  const q = src[i++];
  while (src[i] !== q) { if (i >= src.length || src[i] === '\n') throw new Error(`unterminated string at ${i}`); i += src[i] === '\\' ? 2 : 1; }
  return i + 1;
}
function skipTemplate(src, i) { // src[i] is `
  i++;
  for (;;) {
    if (i >= src.length) throw new Error('unterminated template');
    if (src[i] === '\\') { i += 2; continue; }
    if (src[i] === '`') return i + 1;
    if (src[i] === '$' && src[i + 1] === '{') { i = scan(src, i + 2, '}').end; continue; }
    i++;
  }
}
function skipRegex(src, i) { // src[i] is /
  let inClass = false;
  for (i++; ; i++) {
    if (i >= src.length || src[i] === '\n') throw new Error(`unterminated regex at ${i}`);
    if (src[i] === '\\') { i++; continue; }
    if (src[i] === '[') inClass = true;
    else if (src[i] === ']') inClass = false;
    else if (src[i] === '/' && !inClass) break;
  }
  i++;
  while (/[a-z]/.test(src[i] ?? '')) i++;
  return i;
}
// A '/' starts a regex where a value is expected: after an operator, an opening bracket, or a keyword.
function regexAt(src, i) {
  let j = i - 1;
  while (j >= 0 && /\s/.test(src[j])) j--;
  if (j < 0 || '(,=:[!&|?{};+-*%<>~^'.includes(src[j])) return true;
  const word = src.slice(0, j + 1).match(/[A-Za-z_$]+$/)?.[0];
  return Boolean(word && KEYWORDS.has(word));
}
// From i, up to the `closer` that ends this level. Returns the end, and each top-level argument:
// its raw text and its bare text (only what sits directly at this level; strings as "").
function scan(src, i, closer) {
  const stack = [];
  const args = [{ raw: '', bare: '' }];
  const pairs = { '(': ')', '[': ']', '{': '}' };
  for (;;) {
    if (i >= src.length) throw new Error(`no closing ${closer}`);
    const c = src[i];
    const top = stack.length === 0;
    let next;
    if (c === '/' && src[i + 1] === '/') { next = src.indexOf('\n', i); if (next < 0) next = src.length; }
    else if (c === '/' && src[i + 1] === '*') { next = src.indexOf('*/', i + 2); if (next < 0) throw new Error('unterminated comment'); next += 2; }
    else if (c === "'" || c === '"') next = skipString(src, i);
    else if (c === '`') next = skipTemplate(src, i);
    else if (c === '/' && regexAt(src, i)) next = skipRegex(src, i);
    if (next !== undefined) {
      const arg = args.at(-1);
      arg.raw += src.slice(i, next);
      if (top && c !== '/') arg.bare += '""';
      i = next;
      continue;
    }
    if (top && c === closer) return { end: i + 1, args: args.filter(a => a.raw.trim()) };
    if (pairs[c]) stack.push(pairs[c]);
    else if (c === ')' || c === ']' || c === '}') { if (stack.pop() !== c) throw new Error(`unbalanced ${c} at ${i}`); }
    if (top && c === ',') args.push({ raw: '', bare: '' });
    else { args.at(-1).raw += c; if (top && !pairs[c]) args.at(-1).bare += c; }
    i++;
  }
}

// Every direct argument of every .replaceChildren( call in `src` that could print a value.
function problems(src, file = 'snippet') {
  const found = [];
  for (const match of src.matchAll(/\.replaceChildren\(/g)) {
    const open = match.index + match[0].length; // just after the (
    const line = src.slice(0, open).split('\n').length;
    for (const { raw, bare } of scan(src, open, ')').args) {
      const text = raw.trim();
      const flat = bare.replace(/\?\./g, '.').trim();
      if (text.startsWith('...')) {
        if (text.startsWith('...[') && !/\]\s*\.filter\(Boolean\)$/.test(text)) found.push(`${file}:${line} spreads an unfiltered array`);
        continue;
      }
      const risky = /&&|\|\||\?\?/.test(flat)
        || (flat.includes('?') && /[?:]\s*(null|undefined|false)\b/.test(flat))
        || /^(null|undefined|false)$/.test(flat);
      if (risky) found.push(`${file}:${line} passes a condition directly: ${text.split('\n')[0].slice(0, 70)}`);
    }
  }
  return found;
}

test('the scanner flags each known bad case, and only those', () => {
  const bad = [
    'el.replaceChildren(false && h("p"))', // the first argument
    'el.replaceChildren(...[null])',
    'el.replaceChildren(h("p"), ok ? h("a") : null)',
    'el.replaceChildren(x ?? null)',
    'el.replaceChildren(undefined)',
    // The two that reached the screen.
    "content.replaceChildren(\n  renderChild(child),\n  at.day && at.day !== plan.day && h('p', { class: 'x' }, fill(t, { link: `${a}` })),\n  renderCalendar(plan));",
    "body.replaceChildren(\n  h('p', {}, s.title),\n  s.url && h('a', { href: s.url }, copy.open, h('span', {}, ' ↗')),\n);",
    // Text that would confuse a naive scanner: a regex with brackets and quotes, a nested
    // template holding a quoted closing brace, a comment with a parenthesis.
    "el.replaceChildren(h('p', {}, s.replace(/[(')\"]/g, '')), cond && x)",
    "el.replaceChildren(h('p', {}, `${f(`}`)} and '}' ${\"}\"}`), a && b)",
    "el.replaceChildren(/* ( */ h('p'), a || b)",
  ];
  for (const src of bad) assert.equal(problems(src).length, 1, src);
  const good = [
    'el.replaceChildren(...[a && b, c ? d : null].filter(Boolean))',
    'el.replaceChildren(h("div", {}, a && b), c)',
    "el.replaceChildren(x ? 'a' : '', y ? h('b') : h('c'))",
    'el.replaceChildren(a?.b, ...list.map(f))',
    'el.replaceChildren()',
  ];
  for (const src of good) assert.deepEqual(problems(src), [], src);
  // Broken text fails loudly rather than hanging.
  assert.throws(() => problems("el.replaceChildren(a, 'oops"));
  assert.throws(() => problems('el.replaceChildren(a, `oops'));
  assert.throws(() => problems('el.replaceChildren(a, b'));
});

test('no replaceChildren() call in web/ can print false, null or undefined', () => {
  const dir = new URL('./', import.meta.url);
  const found = [];
  let calls = 0;
  for (const file of readdirSync(dir).filter(f => f.endsWith('.js'))) {
    const src = readFileSync(new URL(file, dir), 'utf8');
    calls += [...src.matchAll(/\.replaceChildren\(/g)].length;
    found.push(...problems(src, file));
  }
  assert.ok(calls > 20, `found only ${calls} calls; is the scanner reading the files?`);
  assert.deepEqual(found, []);
});
