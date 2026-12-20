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

// A new family must not inherit what the last one saw or ticked.
function forgetPlans() {
  try {
    for (const key of Object.keys(localStorage)) if (/^ksh:(seen|read|shown|ticks|mine|last|marks|changes|advice):/.test(key)) localStorage.removeItem(key);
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
  const showSummary = () => {
    panel.replaceChildren(
      h('h2', { id: 'p-family' }, copy.setup.heading),
      h('p', { class: 'muted' }, isReplayFamily ? copy.setup.replay : copy.setup.own),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn', onclick: showForm }, copy.setup.edit),
        !isReplayFamily && h('button', { type: 'button', class: 'btn ghost', onclick: useReplayFamily }, copy.setup.useReplay)));
  };
  const showForm = () => {
    let draft = pupils.map(p => ({ ...p, exam: { ...p.exam } }));
    const status = h('p', { class: 'form-error', role: 'alert' });
    const list = h('div', { class: 'setup-list' });
    const form = h('form', { class: 'setup-form', novalidate: true });
    const draw = focusLast => {
      draft = readForm(form).children.length ? readForm(form).children : draft; // keep what was typed
      list.replaceChildren(...draft.map((child, i) => childFields(child, i + 1, () => {
        draft = readForm(form).children.filter(c => c.ref !== child.ref);
        list.replaceChildren(); draw();
        list.querySelector('input')?.focus();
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
    form.addEventListener('submit', event => {
      event.preventDefault();
      const family = readForm(form);
      if (!parseFamily(family)) { status.textContent = copy.setup.invalid; return; }
      store.set(FAMILY_KEY, family);
      forgetPlans();
      location.reload();
    });
    form.append(list, add, status, h('div', { class: 'actions' },
      h('button', { type: 'submit', class: 'btn' }, copy.setup.save),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => { showSummary(); panel.querySelector('button').focus(); } }, copy.setup.cancel)));
    panel.replaceChildren(h('h2', { id: 'p-family' }, copy.setup.heading), form);
    draw();
    list.querySelector('input').focus();
  };
  showSummary();
  return panel;
}
