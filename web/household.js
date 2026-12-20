// A separate, opt-in notebook for families outside the published replay.
// No local entry is submitted to the school API or marked as a verified notice.
import { dayBrief } from './home.js';
import { renderCalendar } from './calendar.js';
import { weekdayOutlook } from './outlook.js';
import { h } from './dom.js';
import { store } from './store.js';
import { classLabel, formatDate, hueOf } from './view.js';
import { clock12, schoolClock } from './prepare.js';
import { reports, observations, latestReports } from './day.js';
import { MAX_CHILDREN } from './family.js';

export const householdKey = 'ksh:household';
export const historyKey = 'ksh:historical-mode';
export const logKey = (ref, day) => 'ksh:day:' + ref + ':' + day;
export function household() {
  const list = store.get(householdKey);
  return Array.isArray(list) && list.length && list.length <= MAX_CHILDREN && new Set(list.map(p => p?.ref)).size === list.length
    && list.every(p => /^p[0-9a-f]{24}$/.test(p?.ref) && typeof p.name === 'string' && p.name.trim() && p.name.length <= 24
      && typeof p.school === 'string' && p.school.trim() && p.school.length <= 60 && Number.isInteger(p.grade) && p.grade >= 1 && p.grade <= 12
      && clock12(p.start) && clock12(p.end) && p.start < p.end) ? list : null;
}

const input = (name, type, value, attrs) => h('input', { name, type, value, required: true, autocomplete: 'off', ...attrs });
const field = (label, control) => h('label', {}, label, control);
const newRef = () => 'p' + Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2,'0')).join('');

export function renderHousehold(list) {
  const saved = household();
  const rows = h('div', { class: 'daily-fields' });
  const add = h('button', { type: 'button', class: 'btn ghost', onclick: () => append() }, 'Add child');
  const status = h('p', { role: 'alert' });
  function append(p = {}) {
    const row = h('fieldset', { 'data-ref': p.ref ?? newRef() },
      h('legend', {}, 'Child'),
      field('Nickname', input('name', 'text', p.name, { maxlength: 24 })),
      field('School nickname', input('school', 'text', p.school, { maxlength: 60 })),
      field('Class', input('grade', 'number', p.grade, { min: 1, max: 12 })),
      field('Start (IST)', input('start', 'time', p.start)),
      field('End (IST)', input('end', 'time', p.end)),
      h('button', { type: 'button', class: 'btn small ghost', onclick: () => { row.remove(); add.hidden = false; } }, 'Remove child'));
    rows.append(row);
    add.hidden = rows.children.length >= MAX_CHILDREN;
    if (!p.ref && rows.children.length > 1) row.querySelector('input').focus();
  }
  for (const p of saved ?? [{}]) append(p);
  const save = e => {
    e.preventDefault();
    const children = Array.from(rows.children, row => {
      const values = Object.fromEntries(Array.from(row.querySelectorAll('input'), el => [el.name, el.value.trim()]));
      const old = saved?.find(p => p.ref === row.dataset.ref);
      const changed = old && (old.name !== values.name || old.school !== values.school || old.grade !== Number(values.grade));
      return { ...values, grade: Number(values.grade), ref: changed ? newRef() : row.dataset.ref };
    });
    if (new Set(children.map(c => c.name.toLowerCase())).size !== children.length) {
      status.textContent = 'Use a distinct nickname for each child.'; return;
    }
    if (!children.length || children.some(c => !c.name || !c.school || c.end <= c.start)) {
      status.textContent = 'Add at least one child with both nicknames and an end after the start.'; return;
    }
    if (!list || children.some(c => !list.some(p => p.ref === c.ref))) store.set('ksh:widget-detail', false);
    store.set(householdKey, children);
    store.set(historyKey, false);
    if (JSON.stringify(household()) !== JSON.stringify(children)) { status.textContent = 'Could not save. Check browser storage.'; return; }
    location.hash = 'family';
    location.reload();
  };
  return h('section', { class: 'panel daily' },
    h('h2', {}, 'Your daily plan'),
    h('p', {}, 'Use your own schools and times. Record updates by hand on this device. No school, email, SMS or location connection.'),
    h('details', {}, h('summary', {}, list ? 'Edit daily plan' : saved ? 'Resume daily plan' : 'Set up daily plan'),
      h('p', { class: 'small muted' }, 'Use nicknames on a private device. Changing a name, school or class starts a new record. Clear device removes saved data.'),
      h('form', { onsubmit: save }, rows, add, status, h('button', { class: 'btn', type: 'submit' }, 'Save daily plan'))),
    list && h('button', { class: 'btn ghost', onclick: () => {
      store.set(historyKey, true);
      store.set('ksh:widget-detail', false);
      if (!store.get(historyKey)) return;
      location.hash = 'family'; location.reload();
    } }, 'Return to historical mode'));
}

export const following = day => new Date(Date.parse(day) + 86400000).toISOString().slice(0,10);
export function localView(p, day, now) {
  const records = observations(store.get(logKey(p.ref, day)), p.ref, day, now);
  const current = latestReports(records).operation;
  const disputed = current?.key === 'disputed';
  const open = !disputed && ['open','delayed'].includes(current?.key);
  const closed = !disputed && current?.key === 'closed';
  const stamp = disputed ? 'Check school' : current?.label ?? 'Decision pending';
  const reason = disputed ? 'Reports disagree. Check with the school.' : current
    ? current.source + ' · ' + formatDate(schoolClock(new Date(current.time)).date, 'short') + ' · ' + clock12(schoolClock(new Date(current.time)).time) + ' IST'
    : 'No opening report. Check the school calendar, including holidays.';
  return { ref: p.ref, name: p.name, grade: classLabel(p.grade), stamp, reason, closed,
    tone: open ? 'go' : 'check', facts: [], next: !open && !closed ? 'Check the school notice before leaving.' : null };
}

export function renderLog(p, day, now, rerender) {
  const tomorrow = following(day);
  const select = h('select', { name: 'kind', required: true }, h('option', { value: '', disabled: true, selected: true }, 'Choose an update'), Object.entries(reports).map(([key, [,label]]) => h('option', { value: key }, label)));
  const date = h('select', {}, h('option', { value: day }, 'Today · ' + formatDate(day,'short')), h('option', { value: tomorrow }, 'Tomorrow · ' + formatDate(tomorrow,'short')));
  const time = input('time', 'time', schoolClock(now).time);
  time.oninput = () => { time.dataset.edited = 'true'; };
  const result = h('p', { role: 'status' });
  const delay = input('delay', 'number', '', { min: 1, max: 720 });
  const start = input('start', 'time', '');
  const error = h('p', { role: 'alert' });
  const update = () => {
    for (const option of select.options) option.disabled = !option.value || (date.value === tomorrow && reports[option.value][0] !== 'operation');
    if (select.selectedOptions[0]?.disabled) select.value = '';
    delay.disabled = delay.parentElement.hidden = select.value !== 'bus';
    start.disabled = start.parentElement.hidden = select.value !== 'delayed';
  };
  const save = e => {
    e.preventDefault();
    if (!select.value || !clock12(time.value)) { error.textContent = 'Choose an update and report time.'; return; }
    const at = day + 'T' + time.value + ':00+05:30';
    if (Date.parse(at) > Date.now() || schoolClock(new Date()).date !== day) { error.textContent = 'Use a report time from today up to now.'; return; }
    if (select.value === 'delayed' && (start.value <= p.start || start.value >= p.end)) { error.textContent = 'Enter a later start before dismissal.'; return; }
    const key = logKey(p.ref, date.value);
    const stored = store.get(key);
    const event = { ref: p.ref, kind: select.value, source: 'Parent entry', at, forDay: date.value,
      ...(select.value === 'bus' && { delay: Number(delay.value) }), ...(select.value === 'delayed' && { start: start.value }) };
    const entries = Array.isArray(stored) ? stored : [];
    if (!entries.some(x => JSON.stringify(x) === JSON.stringify(event))) entries.push(event);
    store.set(key, entries);
    if (JSON.stringify(store.get(key)) !== JSON.stringify(entries)) { error.textContent = 'Could not save on this device.'; return; }
    rerender();
    const summary = document.getElementById('day-summary');
    result.textContent = 'Saved for ' + date.value + '.';
    summary?.append(result);
    summary?.focus();
  };
  const form = h('form', { onsubmit: save }, field('For', date), field('Update', select),
    field('Reported today (IST)', time), field('Delay in minutes', delay), field('New start (IST)', start),
    h('p', { class: 'muted small' }, 'Use the report time. A later report corrects an earlier one. Conflicting reports at the same time need checking.'),
    error, h('button', { type: 'submit', class: 'btn' }, 'Save update'));
  date.onchange = select.onchange = update;
  update();
  return h('details', { class: 'daily', ontoggle: e => {
    if (e.target.open && !time.dataset.edited) time.value = schoolClock(new Date()).time;
  } }, h('summary', {}, 'Record an update'), form);
}

export function upcoming(list, day, now, evening = false) {
  const outlook = iso => list.map((p, i) => {
    const view = localView(p, iso, now);
    const record = date => latestReports(observations(store.get(logKey(p.ref, date)), p.ref, date, now)).operation;
    const current = record(iso);
    const trend = !current && weekdayOutlook(day, iso, date => record(date)?.key);
    const stamp = trend ? 'School possible' : view.closed ? 'No school' : view.stamp;
    const hours = current?.key === 'open' ? ' · ' + p.start + '–' + p.end + ' IST' : '';
    return { ref: p.ref, hue: hueOf(i), kind: 'plan', title: p.name + ' · ' + stamp,
      text: p.school + hours, basis: trend ? 'Forecast · ' + trend : view.reason };
  });
  return renderCalendar({ day, children: [] }, [], null, null, { local: true, outlook, evening });
}

export function renderSummary(view, kid, log) {
  const s = kid.state;
  const { answer, badge, hint } = dayBrief(view, kid);
  return h('section', { class: 'panel day-summary', id: 'day-summary', tabindex: '-1' },
    h('h2', {}, answer),
    badge && h('strong', {}, badge),
    hint && h('p', {}, hint),
    s.operation !== 'closed' && h('p', { class: 'muted small' }, 'Parent schedule · ' + clock12(s.start) + '–' + clock12(s.end) + ' IST'),
    s.latest.attendance && badge !== s.latest.attendance.label && h('p', {}, 'Attendance · ', s.latest.attendance.label,
      ' · ', clock12(schoolClock(new Date(s.latest.attendance.time)).time)),
    s.phase === 'during' && !s.latest.attendance && badge !== 'Attendance pending' && h('p', { class: 'muted' }, 'Attendance unconfirmed'),
    log,
    s.actions.length > 1 && h('details', {}, h('summary', {}, 'All updates'),
      h('ul', {}, s.actions.map(a => h('li', {}, a.stamp && h('strong', {}, a.stamp + ' · '), a.text)))),
    s.history.length > 0 && h('details', {}, h('summary', {}, 'Report history · latest first'),
      h('ol', {}, s.history.map(e => h('li', {}, new Date(e.time).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }),
        ' · ', e.label, h('span', { class: 'muted small' }, ' · ' + e.source))))));
}
