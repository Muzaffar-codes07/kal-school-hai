// "Before school" on a child's page (#71, #74): what to bring, the parent's own reminders,
// getting there and whom to ask. Ticks and reminders stay on this device.
// Bring and travel lines come from web/sample.js until the plan publishes them, so each is
// marked Sample and has no Why?.
import * as copy from './copy.js';
import { fill, formatDate } from './view.js';
import { store, storedMap } from './store.js';
import { h } from './dom.js';
import { describeTravel, parseRoute } from './travel.js';

const MAX_MINE = 10;
const MAX_TEXT = 80;

// "07:45" -> "7:45 am", with a no-break space so it never splits.
export function clock12(hhmm) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm ?? '');
  if (!m) return null;
  const hour = Number(m[1]);
  return `${hour % 12 || 12}:${m[2]}\u00a0${hour < 12 ? 'am' : 'pm'}`;
}

// The widget's short list (#74). School items (sample for now) come first; the parent's own
// reminders follow as one line whose text stays off the widget. At most `max` lines, and
// "+N more" counts every item not shown. Nothing when everything is ticked.
export function describeWidgetTodo(prep, max = 3) {
  const school = prep.campus ? prep.bring.filter(item => !item.done).map(item => item.text) : [];
  const yours = prep.reminders.filter(item => !item.done).length;
  const count = school.length + yours;
  if (!count) return null;
  const shown = school.slice(0, Math.max(0, yours ? max - 1 : max));
  const more = school.length - shown.length;
  return {
    count,
    heading: fill(copy.widget.todo, { count }),
    school: shown,
    yours: yours === 0 ? null : yours === 1 ? copy.widget.yoursOne : fill(copy.widget.yours, { count: yours }),
    more: more > 0 ? fill(copy.widget.more, { count: more }) : null,
  };
}

// Where a child's school day is at `now` (#73), on the plan day itself, in the school's time
// zone. A scheduled time proves only the schedule, so it never says "dismissed", "arrived" or
// where a child is. No phase on any other day, for a day the notices leave open, or without times.
const SCHOOL_TZ = 'Asia/Kolkata';
export function schoolClock(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: SCHOOL_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map(p => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

// "Today" or "Tomorrow" only for exactly that calendar date in school time (#59). The replay
// day is in the past, so the real clock never labels it.
export function relativeDay(day, now) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime()) || !/^\d{4}-\d{2}-\d{2}$/.test(day ?? '')) return null;
  const today = schoolClock(now).date;
  const next = schoolClock(new Date(now.getTime() + 86_400_000)).date;
  return day === today ? copy.header.today : day === next ? copy.header.tomorrow : null;
}

export function describeDayPhase(view, extra, day, now) {
  // No phase from a closure or notices that disagree (#73); stale data is left out by the caller.
  if (!(now instanceof Date) || Number.isNaN(now.getTime()) || view.tone === 'check' || view.closed) return null;
  if (view.facts?.some(fact => fact.state === 'disputed')) return null;
  const { start, end } = extra?.times ?? {};
  if (!clock12(start) || !clock12(end) || start >= end) return null;
  const at = schoolClock(now);
  if (at.date !== day) return null;
  if (at.time < start) return { phase: 'before', text: fill(copy.phase.before, { start: clock12(start) }) };
  if (at.time < end) return { phase: 'during', text: fill(copy.phase.during, { end: clock12(end) }) };
  return { phase: 'after', text: fill(copy.phase.after, { end: clock12(end) }) };
}

// view: describeChild's result. extra: this child's entry in web/sample.js.
// A tick belongs to the child, the day and the item's words, so changed words start unticked.
// The parent's usual way to school (#66 phase 1). Kept on this device only, never sent.
export const WAYS = ['bus', 'drop', 'walk', 'public'];

// The bus only as the notices state it, and only for a child who takes it: no assumed bus
// access, and no pickup time unless a notice gives one.
function busRow(view) {
  const fact = view.facts?.find(f => f.key === 'transport');
  if (!fact || fact.state === 'notStated') return { label: copy.prepare.bus, value: copy.prepare.busUnknown };
  return { label: copy.prepare.bus, value: fact.text, note: fact.note ?? null, from: copy.prepare.fromNotice };
}

// trip: this child's legs and road advisories in the v2 plan's shape (web/travel.js).
export function describePrepare(view, extra, { day, ticks = {}, mine = [], way = null, trip = null, now, stale = false, route = '' } = {}) {
  const mode = view.tone === 'go' || view.tone === 'test' ? 'campus' : view.tone === 'hybrid' ? 'if' : 'check';
  const bring = mode === 'check' ? [] : (extra?.bring ?? []).map(text => {
    const id = `${view.ref}|${day}|${text}`;
    return { id, text, done: ticks[id] === true };
  });
  const reminders = (Array.isArray(mine) ? mine : [])
    .filter(r => r && typeof r.id === 'string' && typeof r.text === 'string')
    .map(r => ({ id: r.id, text: r.text, done: r.done === true }));
  const t = extra?.times ?? {};
  const start = clock12(t.start);
  const end = clock12(t.end);
  const usual = WAYS.includes(way) ? way : null;
  const legs = mode === 'check' || !trip ? null : describeTravel(trip, { day, now, stale, way: usual, route: parseRoute(route) });
  // Getting there only for a day a child goes in, or may (#66): nothing about the trip otherwise.
  // A denied trip (a disagreement, or a plan that withholds it) keeps only its reason (#66).
  const travel = mode === 'check' || legs?.denied ? [] : [
    clock12(t.gate) && { label: copy.prepare.gate, value: clock12(t.gate), sample: true },
    start && end && { label: copy.prepare.day, value: fill(copy.prepare.range, { start, end }), sample: true },
    usual === 'bus' && !legs?.legs.some(leg => leg.bus) && busRow(view),
  ].filter(Boolean);
  // Only what is certainly needed counts on the widget: things to bring for a child going in,
  // and the parent's own reminders.
  const left = [...(mode === 'campus' ? bring : []), ...reminders].filter(item => !item.done).length;
  return {
    ref: view.ref,
    name: view.name,
    campus: mode === 'campus',
    lead: mode === 'if' ? fill(copy.prepare.bringIf, { name: view.name }) : mode === 'check' ? copy.prepare.bringCheck : null,
    bring,
    reminders,
    getting: mode !== 'check',
    way: usual,
    travel,
    trip: legs,
    left,
  };
}

const sampleChip = () => h('span', { class: 'chip is-sample' }, copy.prepare.sample);

const check = (item, onchange, extra) => h('li', { class: `check${item.done ? ' is-done' : ''}` },
  h('label', {},
    h('input', { type: 'checkbox', checked: item.done, onchange: event => {
      event.target.closest('li').classList.toggle('is-done', event.target.checked);
      onchange(event.target.checked);
    } }),
    h('span', {}, item.text)),
  extra);

// keys: { ticks, mine } storage keys for this school and day; way: the family's usual ways.
// One way of the trip (#66): the school's bus leg, then each road advisory with its source and time.
const renderLeg = leg => h('div', { class: 'leg' },
  h('dt', {}, leg.label),
  h('dd', {},
    leg.bus && [leg.bus.value, leg.bus.from && h('span', { class: 'row-note' }, leg.bus.from)],
    leg.roads.map(road => (road.recheck
      ? h('span', { class: 'road is-recheck' }, road.recheck)
      : h('span', { class: 'road' }, h('strong', {}, `${copy.travel.road}: `), road.headline,
        road.onRoute === 'yes' && [' ', h('span', { class: 'chip is-alert' }, copy.travel.onRoute)],
        road.onRoute === 'maybe' && [' ', h('span', { class: 'chip' }, copy.travel.maybeRoute)],
        road.sample && [' ', h('span', { class: 'chip is-sample' }, copy.travel.sample)],
        road.onRoute === 'no' && h('span', { class: 'row-note' }, copy.travel.offRoute),
        h('span', { class: 'row-note' }, `${road.source} · ${road.when}`))))));

// Dated reports are history, never a replacement for the school's travel guidance.
export function travelHistory(state) {
  const events = state?.history.filter(e => ['transport', 'pickup', 'journey', 'route'].includes(e.group)) ?? [];
  return h('div', { class: 'travel-history', hidden: !events.length },
    h('h3', {}, 'Journey reports · latest first'),
    h('ol', {}, events.map(e => h('li', {},
      h('strong', {}, e.label), ' · ', clock12(schoolClock(new Date(e.time)).time),
      h('span', { class: 'muted small' }, ' · ', e.source)))));
}

export function renderPrepare(view, extra, { day, keys, site, trip = null, now, stale = false, state, local = false }) {
  const mineAll = () => storedMap(keys.mine);
  const saveMine = list => store.set(keys.mine, { ...mineAll(), [view.ref]: list });
  const read = () => describePrepare(view, extra, { day, ticks: storedMap(keys.ticks), mine: mineAll()[view.ref], way: storedMap(keys.way)[view.ref], trip, now, stale, route: keys.route ? storedMap(keys.route)[view.ref] ?? '' : '' });
  const prep = read();

  const tick = id => done => {
    const ticks = storedMap(keys.ticks);
    if (done) ticks[id] = true; else delete ticks[id];
    store.set(keys.ticks, ticks);
  };

  const status = h('p', { class: 'visually-hidden', role: 'status' });
  const mineList = h('ul', { class: 'checks' });
  const input = h('input', {
    type: 'text', maxlength: String(MAX_TEXT), autocomplete: 'off', enterkeyhint: 'done',
    'aria-label': fill(copy.prepare.addLabel, { name: view.name }),
  });
  const drawMine = () => {
    const { reminders } = read();
    mineList.replaceChildren(...(reminders.length === 0
      ? [h('li', { class: 'muted' }, copy.prepare.mineNone)]
      : reminders.map(r => check(r, done => saveMine(read().reminders.map(x => (x.id === r.id ? { ...x, done } : x))),
        h('button', {
          type: 'button', class: 'remove', 'aria-label': fill(copy.prepare.remove, { text: r.text }),
          onclick: () => { saveMine(read().reminders.filter(x => x.id !== r.id)); drawMine(); input.focus(); },
        }, '×')))));
  };
  const add = () => {
    const text = input.value.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
    if (!text) return;
    const list = read().reminders;
    if (list.length >= MAX_MINE) { status.textContent = copy.prepare.full; return; }
    saveMine([...list, { id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text, done: false }]);
    input.value = '';
    drawMine();
  };
  drawMine();

  const routeSummary = h('span', { class: 'muted small' });
  const rows = h('div', {});
  const drawRows = () => {
    const cur = read();
    const roads = cur.trip?.legs.flatMap(leg => leg.roads) ?? [];
    const match = roads.find(road => road.onRoute === 'yes');
    routeSummary.textContent = cur.trip?.note ? 'Check with school'
      : match ? (match.sample ? 'Sample · ' : '') + 'Road alert on your route'
      : roads.length ? (roads.every(r => r.sample) ? 'Sample · ' : '') + 'Road update'
      : cur.way ? copy.prepare.ways[cur.way] : 'Getting there';
    rows.replaceChildren(...[
      h('dl', { class: 'rows' }, cur.travel.map(row => h('div', {},
        h('dt', {}, row.label),
        h('dd', {}, row.value, row.note && h('span', { class: 'row-note' }, row.note), row.from && h('span', { class: 'row-note' }, row.from),
          row.sample && h('span', { class: 'chip is-sample' }, copy.prepare.sample)))),
        cur.trip?.legs.map(renderLeg)),
      cur.trip?.note && h('p', { class: 'travel-note' }, cur.trip.note),
      cur.trip?.unavailable && h('p', { class: 'muted small' }, cur.trip.unavailable)].filter(Boolean));
  };
  const wayId = `way-${view.ref}`;
  const waySelect = h('select', { id: wayId, onchange: event => {
    const ways = storedMap(keys.way);
    if (WAYS.includes(event.target.value)) ways[view.ref] = event.target.value; else delete ways[view.ref];
    store.set(keys.way, ways);
    drawRows();
  } }, h('option', { value: '' }, copy.prepare.wayUnset), WAYS.map(way => h('option', { value: way, selected: prep.way === way }, copy.prepare.ways[way])));
  drawRows();
  // The roads on the way (#66): matched on this device against each advisory's road.
  const routeId = `route-${view.ref}`;
  const routeStatus = h('span', { class: 'visually-hidden', role: 'status' });
  const routeInput = () => h('div', { class: 'route' },
    h('label', { for: routeId }, fill(copy.travel.routeLabel, { name: view.name })),
    h('input', {
      id: routeId, type: 'text', maxlength: '300', autocomplete: 'off', placeholder: copy.travel.routeHint,
      'aria-describedby': `${routeId}-note`, value: storedMap(keys.route)[view.ref] ?? '',
      onchange: event => {
        const all = storedMap(keys.route);
        const roads = parseRoute(event.target.value);
        if (roads.length) all[view.ref] = roads.join(', '); else delete all[view.ref];
        store.set(keys.route, all);
        event.target.value = all[view.ref] ?? '';
        routeStatus.textContent = copy.travel.routeSaved;
        drawRows();
      },
    }),
    h('p', { class: 'muted small', id: `${routeId}-note` }, copy.travel.routeNote),
    routeStatus);

  return h('section', { class: 'prepare', 'data-tone': view.tone, 'aria-label': 'Travel and preparation' },
    (prep.getting || local) && h('details', { class: 'travel-panel', open: prep.trip?.denied || prep.trip?.legs.some(leg => leg.roads.some(road => road.onRoute === 'yes')) },
      h('summary', {}, 'Route & transport', routeSummary),
      h('div', { class: 'prep-block' },
        travelHistory(state),
        local && !prep.getting && h('p', { class: 'muted small' }, 'Usual route only. Check school instructions before leaving.'),
        !prep.trip?.denied && [
          h('label', { for: wayId }, fill(copy.prepare.wayLabel, { name: view.name })),
          waySelect,
          h('p', { class: 'muted small' }, local ? 'Saved on this device. Enter bus or pickup changes under Record an update.' : copy.prepare.wayNote),
          keys.route && routeInput()],
        rows,
        !prep.trip?.denied && h('p', { class: 'muted small' }, 'No live traffic, map or arrival estimate. Confirm changes with your transport provider.'))),
    h('details', { class: 'checklist' },
      h('summary', { id: 'prep-title' }, copy.prepare.heading, ' ', h('span', { class: 'h-date' }, formatDate(day, 'short'))),
      h('div', { class: 'prep-block' },
        h('h3', {}, copy.prepare.bring, ' ', prep.bring.length > 0 && sampleChip()),
        prep.lead && h('p', { class: 'muted' }, prep.lead),
        prep.bring.length > 0 && h('ul', { class: 'checks' }, prep.bring.map(item => check(item, tick(item.id))))),
      h('div', { class: 'prep-block' },
        h('h3', {}, copy.prepare.mine),
        h('p', { class: 'muted small' }, copy.prepare.mineNote),
        mineList,
        h('form', { class: 'prep-add', onsubmit: event => { event.preventDefault(); add(); } },
          input, h('button', { type: 'submit', class: 'btn small' }, copy.prepare.add)),
        status),
      site && h('div', { class: 'prep-block' },
        h('h3', {}, copy.prepare.ask),
        h('p', {}, copy.prepare.askText, ' ',
          h('a', { href: site, target: '_blank', rel: 'noopener noreferrer' }, copy.prepare.site, h('span', { 'aria-hidden': 'true' }, ' ↗')))),
      extra && h('p', { class: 'cal-note' }, copy.prepare.sampleNote)),
  );
}
