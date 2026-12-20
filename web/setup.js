// Your family, set up on this device (#61): nickname, class, lessons that day and the unit
// test, for 1-5 children. What is sent is only what the API takes (family.js requestFor):
// never a nickname. Saving reloads the page so every part of it uses the new family.
import * as copy from './copy.js';
import { DAY, FAMILY_KEY, MAX_CHILDREN, isReplayFamily, parseFamily, pupils } from './family.js';
import { classLabel, fill, formatDate } from './view.js';
import { store } from './store.js';
import { h } from './dom.js';

const ANSWERS = ['YES', 'NO', 'UNKNOWN'];
const REFS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const SAVED_KEY = 'ksh:setup-saved';
// Saving reloads the page: this page load says, on every redraw, that the family was saved.
const saved = store.get(SAVED_KEY) === true;
if (saved) store.set(SAVED_KEY, null);

// A new family must not inherit what the last one saw or ticked.
function forgetPlans() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (/^ksh:(seen|read|shown|ticks|mine|last|marks|changes|advice|way|route|alerted):(?!daily(?:$|:))/.test(key)) localStorage.removeItem(key);
    }
    store.set('ksh:widget-detail', false);
  } catch { /* storage blocked: nothing was kept */ }
}

export function useReplayFamily() {
  try { localStorage.removeItem(FAMILY_KEY); } catch { /* nothing kept */ }
  forgetPlans();
  location.reload();
}

const choice = (name, legend, value) => h('fieldset', { class: 'choice' },
  h('legend', {}, legend),
  ANSWERS.map(answer => h('label', {},
    h('input', { type: 'radio', name, value: answer, checked: value === answer, required: true }),
    h('span', {}, copy.setup.options[answer]))));

function childFields(child, n, onRemove, canRemove) {
  const id = `s-${child.ref}`;
  return h('fieldset', { class: 'setup-child', 'data-ref': child.ref },
    h('legend', {}, fill(copy.setup.child, { n })),
    h('label', { for: `${id}-name` }, copy.setup.name),
    h('input', { id: `${id}-name`, name: 'name', type: 'text', maxlength: '24', required: true, autocomplete: 'off', value: child.name ?? '', 'aria-describedby': `${id}-name-hint` }),
    h('p', { id: `${id}-name-hint`, class: 'muted small' }, copy.setup.nameHint),
    h('label', { for: `${id}-grade` }, copy.setup.grade),
    h('select', { id: `${id}-grade`, name: 'grade', required: true },
      !child.grade && h('option', { value: '', selected: true }, copy.setup.chooseGrade),
      Array.from({ length: 12 }, (_, i) => h('option', { value: String(i + 1), selected: child.grade === i + 1 }, classLabel(i + 1)))),
    choice(`${id}-lessons`, fill(copy.setup.lessons, { day: formatDate(DAY, 'short') }), child.lessonScheduled),
    choice(`${id}-test`, copy.setup.test, child.exam?.scheduled),
    h('label', { for: `${id}-date` }, copy.setup.testDate),
    h('input', { id: `${id}-date`, name: 'date', type: 'date', required: true, value: child.exam?.originalDate ?? '', 'aria-describedby': `${id}-date-hint` }),
    h('p', { id: `${id}-date-hint`, class: 'muted small' }, copy.setup.testDateHint),
    canRemove && h('button', {
      type: 'button', class: 'btn small ghost',
      'aria-label': child.name ? fill(copy.setup.remove, { name: child.name }) : fill(copy.setup.removeUnnamed, { n }),
      onclick: onRemove,
    }, copy.setup.remove.replace(' {name}', '')));
}

// What a child's details still need, in form order, so the first gap gets focus (#61).
export function missingFields(child) {
  return [
    !child?.name && 'name',
    !(Number.isInteger(child?.grade) && child.grade >= 1 && child.grade <= 12) && 'grade',
    !ANSWERS.includes(child?.lessonScheduled) && 'lessons',
    !ANSWERS.includes(child?.exam?.scheduled) && 'test',
    !/^\d{4}-\d{2}-\d{2}$/.test(child?.exam?.originalDate ?? '') && 'date',
  ].filter(Boolean);
}

// The controls for one field of one child: radios for an answer, else the single control.
const controlsFor = (form, ref, field) => (field === 'lessons' || field === 'test'
  ? [...form.querySelectorAll(`input[name="s-${ref}-${field}"]`)]
  : [form.querySelector(`#s-${ref}-${field}`)].filter(Boolean));

// "a, b and c"
const listOf = words => (words.length > 1 ? `${words.slice(0, -1).join(', ')}${copy.setup.and}${words.at(-1)}` : words[0] ?? '');

// The message for the gaps, naming each child and what it needs.
export function gapsMessage(children) {
  const gaps = children.map((child, i) => ({ n: i + 1, ref: child.ref, fields: missingFields(child) })).filter(g => g.fields.length);
  const text = gaps.map(g => fill(copy.setup.missing, { n: g.n, fields: listOf(g.fields.map(f => copy.setup.fields[f])) })).join(' ');
  return { gaps, text };
}

// Read the form back into the family shape, then let parseFamily decide if it is usable.
function readForm(form) {
  const children = [...form.querySelectorAll('.setup-child')].map(set => {
    const ref = set.dataset.ref;
    const picked = name => set.querySelector(`input[name="s-${ref}-${name}"]:checked`)?.value;
    return {
      ref,
      name: set.querySelector('[name="name"]').value.replace(/\s+/g, ' ').trim(),
      grade: Number(set.querySelector('[name="grade"]').value),
      lessonScheduled: picked('lessons'),
      exam: { kind: 'UNIT', originalDate: set.querySelector('[name="date"]').value, scheduled: picked('test') },
    };
  });
  return { children };
}

export function renderSetup() {
  const panel = h('section', { class: 'panel setup', 'aria-labelledby': 'p-family' });
  const showSummary = (justSaved = false) => {
    panel.replaceChildren(...[
      h('h2', { id: 'p-family' }, copy.setup.heading),
      justSaved && h('p', { class: 'saved-note', role: 'status' }, copy.setup.saved),
      h('p', { class: 'muted' }, isReplayFamily ? copy.setup.replay : copy.setup.own),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn', onclick: () => showForm() }, copy.setup.edit),
        !isReplayFamily && h('button', { type: 'button', class: 'btn ghost', onclick: useReplayFamily }, copy.setup.useReplay)),
    ].filter(Boolean));
  };
  const showForm = () => {
    let draft = pupils.map(p => ({ ...p, exam: { ...p.exam } }));
    const status = h('p', { class: 'form-error', role: 'alert' });
    const said = h('p', { class: 'visually-hidden', role: 'status' }); // removals, said politely
    const alertWith = text => { status.textContent = ''; setTimeout(() => { status.textContent = text; }, 50); };
    const list = h('div', { class: 'setup-list' });
    const form = h('form', { class: 'setup-form', novalidate: true });
    const draw = focusLast => {
      draft = readForm(form).children.length ? readForm(form).children : draft; // keep what was typed
      list.replaceChildren(...draft.map((child, i) => childFields(child, i + 1, () => {
        const who = readForm(form).children[i]?.name || fill(copy.setup.child, { n: i + 1 });
        draft = readForm(form).children.filter(c => c.ref !== child.ref);
        list.replaceChildren(); draw();
        said.textContent = fill(copy.setup.removed, { who });
        // Focus the child that took its place, or the last one.
        list.children[Math.min(i, list.children.length - 1)]?.querySelector('input')?.focus();
      }, draft.length > 1)));
      add.hidden = draft.length >= MAX_CHILDREN;
      if (focusLast) list.lastElementChild.querySelector('input').focus();
    };
    const add = h('button', { type: 'button', class: 'btn small ghost', onclick: () => {
      draft = readForm(form).children;
      const used = new Set(draft.map(c => c.ref));
      const ref = [...REFS].find(r => !used.has(r));
      draft.push({ ref, name: '', grade: null, lessonScheduled: null, exam: { kind: 'UNIT', originalDate: '', scheduled: null } });
      list.replaceChildren(); draw(true);
    } }, copy.setup.add);
    // A field the parent changes is no longer marked as missing.
    const settle = event => {
      const el = event.target;
      const group = el.type === 'radio' ? form.querySelectorAll(`input[name="${el.name}"]`) : [el];
      group.forEach(x => x.removeAttribute('aria-invalid'));
    };
    form.addEventListener('input', settle);
    form.addEventListener('change', settle);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const family = readForm(form);
      form.querySelectorAll('[aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
      const { gaps, text } = gapsMessage(family.children);
      if (gaps.length) {
        for (const g of gaps) for (const f of g.fields) controlsFor(form, g.ref, f).forEach(el => el.setAttribute('aria-invalid', 'true'));
        alertWith(text);
        controlsFor(form, gaps[0].ref, gaps[0].fields[0])[0]?.focus();
        return;
      }
      if (!parseFamily(family)) { alertWith(copy.setup.invalid); return; }
      store.set(FAMILY_KEY, family);
      if (JSON.stringify(store.get(FAMILY_KEY)) !== JSON.stringify(family)) { alertWith('Could not save on this device.'); return; }
      store.set(SAVED_KEY, true);
      forgetPlans();
      location.reload();
    });
    form.append(list, add, status, said, h('div', { class: 'actions' },
      h('button', { type: 'submit', class: 'btn' }, copy.setup.save),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => { showSummary(); panel.querySelector('button').focus(); } }, copy.setup.cancel)));
    panel.replaceChildren(h('h2', { id: 'p-family' }, copy.setup.heading), form);
    draw();
    list.querySelector('input').focus();
  };
  showSummary(saved);
  return panel;
}
