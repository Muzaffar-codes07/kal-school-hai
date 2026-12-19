// Parent screen, v2: a family page, one page per child, and your details.
// Fetch the plan, render the page the address asks for, open the notice behind each line.
// All API text goes through textContent, never innerHTML.
import { API_BASE } from './config.js';
import { pupils, request, school } from './family.js';
import * as copy from './copy.js';
import {
  ApiError, describeCalendar, describeChild, describeError, describeEvidence, describeHeader, describeNotifications,
  describeProfile, describeTasks, describeWidget, deviceAlert, diffPlans, fill, formatDate, hueOf,
  isSettled, mainLine, validateEvidence, validatePlan,
} from './view.js';
import { h, icon } from './dom.js';

const root = `${API_BASE}/v1/schools/${school.id}`;
const $ = id => document.getElementById(id);
const view = $('view');
const content = $('content');
const meta = $('meta');
const refresh = $('refresh');
const title = $('view-title');
const sheet = $('why');
const inbox = $('inbox');
const bell = $('bell');
const bellCount = $('bell-count');
// ?view=widget shows the widget alone, for a home screen or a phone widget later (#59).
const widgetOnly = new URLSearchParams(location.search).get('view') === 'widget';
document.documentElement.classList.toggle('widget-only', widgetOnly);

let latest = 0; // sequence number of the newest plan request
let shown = null; // the plan on screen
let checkedAt = null;
let shownRequestId = null; // x-request-id of the reply on screen, when the API exposes it
let changes = null; // what changed at the newest revision, kept while that revision is on screen
let calOffset = 0; // calendar week shown: 0 is the plan day's week
const sources = new Map(); // `${revision}/${clauseId}` -> Promise<evidence record>

// Browser storage holds only the fictional replay plan and two settings. It can be blocked,
// so every access is guarded: the page still works, it just won't remember.
const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* not remembered */ } },
};
const scope = `${API_BASE}:${school.id}:${request.day}`;
const seenKey = `ksh:seen:${scope}`; // the last plan shown, so a later visit can say what changed
const readKey = `ksh:read:${scope}`; // the revision whose notifications were opened
const alertsKey = 'ksh:alerts'; // device alerts turned on

// The API's request ID ties what the parent sees to the Lambda log. A browser can read it
// only if the API lists x-request-id in Access-Control-Expose-Headers.
const REQUEST_ID = /^[\w.:-]{1,128}$/;

async function fetchJson(path, init = {}) {
  if (!API_BASE) throw new ApiError('NOT_CONFIGURED');
  let res;
  try {
    res = await fetch(root + path, { ...init, cache: 'no-store', signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new ApiError(0);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body);
  const id = res.headers.get('x-request-id');
  return { body, requestId: id && REQUEST_ID.test(id) ? id : null };
}

// No-break space, so "3:00 pm" never splits across lines.
const clock = date => date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '\u00a0');

function setBusy(busy) {
  refresh.disabled = busy;
  refresh.classList.toggle('is-busy', busy);
  view.setAttribute('aria-busy', String(busy));
}

async function load() {
  const seq = ++latest;
  setBusy(true);
  if (!shown) renderPending();
  try {
    const { body, requestId } = await fetchJson('/plans/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    });
    const plan = validatePlan(body, request, school.id);
    if (seq !== latest) return; // a newer request is in flight
    if (shown && plan.revision < shown.revision) {
      // Keep the newer plan, but say so: this happens when the service is reset between demo takes.
      renderBanner(fill(copy.ui.olderPlan, { older: plan.revision, shown: shown.revision }), { reload: true });
      return;
    }
    const fresh = !shown || plan.revision !== shown.revision;
    if (fresh) calOffset = 0;
    const diff = diffPlans(shown ?? store.get(seenKey), plan, pupils);
    if (diff) changes = diff;
    else if (changes?.toRevision !== plan.revision) changes = null;
    shown = plan;
    shownRequestId = requestId;
    checkedAt = new Date();
    store.set(seenKey, { revision: plan.revision, children: plan.children });
    if (diff) alertDevice(diff);
    render({ fresh });
  } catch (error) {
    if (seq !== latest) return;
    if (shown) renderBanner(fill(copy.ui.refreshFailed, { time: clock(checkedAt) }));
    else renderError(error);
  } finally {
    if (seq === latest) setBusy(false);
  }
}

// #family (the default), #child-K, or #you.
function route() {
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash === 'you') return { page: 'you' };
  const ref = hash.startsWith('child-') ? hash.slice(6) : null;
  return pupils.some(p => p.ref === ref) ? { page: 'child', ref } : { page: 'family' };
}

// From the widget alone, a child's row opens the whole page at that child.
function childHref(ref) {
  if (!widgetOnly) return `#child-${ref}`;
  const url = new URL(location.href);
  url.searchParams.delete('view');
  url.hash = `child-${ref}`;
  return url.href;
}

function renderPending() {
  meta.textContent = copy.header.checking;
  content.replaceChildren(h('div', { class: 'skeleton', 'aria-hidden': 'true' },
    h('span', { class: 'bar-s w35' }), h('span', { class: 'bar-s w60 tall' }), h('span', { class: 'bar-s w90' }), h('span', { class: 'bar-s w80' })));
}

function render({ fresh = false, focus = false } = {}) {
  const plan = shown;
  const at = route();
  const header = describeHeader(plan);
  const views = pupils.map(pupil => describeChild(plan.children.find(c => c.ref === pupil.ref), pupil));
  const tasks = describeTasks(views);
  renderService();
  renderPeople(at);
  renderBell(describeNotifications(changes, tasks), plan.revision);
  refresh.hidden = false;
  meta.replaceChildren(
    h('span', {}, header.basis),
    // A recheck that finds the same plan says so; otherwise it would look as if nothing happened.
    h('span', { class: `checked${fresh ? '' : ' is-same'}` },
      fill(fresh ? copy.header.checked : copy.header.checkedSame, { time: clock(checkedAt) })),
  );
  document.body.dataset.page = at.page;
  if (widgetOnly) {
    content.replaceChildren(renderWidget(describeWidget(plan, views)));
  } else if (at.page === 'child') {
    const index = pupils.findIndex(p => p.ref === at.ref);
    const child = views[index];
    setTitle(child.name, `${child.grade} · ${header.day}`);
    const updated = new Set(changes?.children.find(c => c.ref === child.ref)?.items.map(item => item.key));
    content.replaceChildren(renderChild(child, plan.revision, index, fresh, updated), renderCalendar(plan, views, child.ref));
  } else if (at.page === 'you') {
    setTitle(copy.profile.heading, copy.profile.intro);
    content.replaceChildren(renderProfile(describeProfile(pupils, school)));
  } else {
    setTitle(header.day, school.name);
    content.replaceChildren(renderWidget(describeWidget(plan, views)), renderCalendar(plan, views, null), renderTasks(tasks, plan.revision));
  }
  if (focus) title.focus();
}

function setTitle(text, sub) {
  title.textContent = text;
  $('view-sub').textContent = sub;
  document.title = `${text} · Kal School Hai?`;
}

// The rail (laptop) or the bottom bar (phone): the family, each child, then you.
function renderPeople(at) {
  const item = (href, current, badge, label, hue = '') => h('li', {},
    h('a', { href, class: `person${hue ? ` hue-${hue}` : ''}`, 'aria-current': current ? 'page' : null },
      h('span', { class: 'person-badge', 'aria-hidden': 'true' }, badge), h('span', { class: 'person-name' }, label)));
  $('people').replaceChildren(
    item('#family', at.page === 'family', icon('family', 20), copy.nav.family),
    ...pupils.map((p, i) => item(`#child-${p.ref}`, at.page === 'child' && at.ref === p.ref, p.name.slice(0, 1), p.name, hueOf(i))),
    h('li', { class: 'rail-end', 'aria-hidden': 'true' }),
    item('#you', at.page === 'you', icon('you', 20), copy.nav.you),
  );
}

// The first thing on a phone. Each child's row opens that child's page.
function renderWidget(widget) {
  // No entrance animation here: it would lift the tilted card behind the widget above it.
  return h('article', { class: 'widget', 'aria-labelledby': 'widget-label' },
    h('div', { class: 'widget-head' },
      h('span', { class: 'icon-dot', 'aria-hidden': 'true' }, icon('day')),
      h('h2', { class: 'widget-label', id: 'widget-label' }, copy.widget.label),
      h('span', { class: 'widget-date' }, widget.date),
    ),
    h('ul', { class: 'widget-kids' }, widget.children.map(kid => h('li', {},
      h('a', { class: `kid hue-${kid.hue}`, href: childHref(kid.ref) },
        h('span', { class: 'avatar', 'aria-hidden': 'true' }, kid.initial),
        h('span', { class: 'kid-top' },
          h('span', { class: 'kid-name' }, kid.name, h('span', { class: 'visually-hidden' }, `, ${kid.grade}:`)),
          h('span', { class: `stamp${kid.settled ? '' : ' is-open'}` }, kid.stamp),
        ),
        h('span', { class: 'kid-line' }, kid.line),
        h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'),
      )))),
    h('p', { class: 'widget-basis' }, widget.basis),
  );
}

// Everything to act on or check, for everyone, in one list. Alerts first.
function renderTasks(tasks, revision) {
  return h('section', { class: 'tasks', 'aria-labelledby': 'tasks-title' },
    h('h2', { id: 'tasks-title' }, copy.tasks.heading),
    tasks.length === 0
      ? h('p', { class: 'muted' }, copy.tasks.none)
      : h('ul', {}, tasks.map(task => h('li', { class: `task hue-${task.hue}` },
        h('div', { class: 'task-head' },
          h('span', { class: `chip${task.kind === 'alert' ? ' is-alert' : ''}` }, task.kind === 'alert' ? copy.tasks.alert : copy.tasks.todo),
          h('a', { class: 'task-who', href: childHref(task.ref) }, `${task.name} · ${task.label}`),
        ),
        h('p', {}, task.text),
        task.fact?.evidence.length > 0 && whyButton(task.name, task.fact, revision),
      ))),
  );
}

// Calendar: a week strip and, below it, the week's dated items on a timeline.
// The strip is a picture of the list, so only the list is read out.
function renderCalendar(plan, views, ref) {
  const month = h('span', { class: 'cal-month' });
  const range = h('p', { class: 'visually-hidden', 'aria-live': 'polite' });
  const body = h('div', { class: 'cal-body' });
  const go = step => { calOffset = step === 0 ? 0 : calOffset + step; draw(); };
  const draw = () => {
    const cal = describeCalendar(plan, views, { offset: calOffset, ref });
    month.textContent = cal.label;
    range.textContent = cal.range;
    body.replaceChildren(...[
      h('ol', { class: 'strip', 'aria-hidden': 'true' }, cal.days.map(day => h('li', {
        class: [`is-${day.when}`, day.items.length ? 'has-items' : 'is-quiet'].join(' '),
      },
      h('span', { class: 'wd' }, day.weekday),
      h('span', { class: 'dn' }, day.date),
      h('span', { class: 'marks' }, day.marks.slice(0, 3).map(hue => h('i', { class: `hue-${hue}` })))))),
      cal.offset !== 0 && h('button', { type: 'button', class: 'btn small', onclick: () => go(0) }, copy.calendar.back),
      cal.empty
        ? h('p', { class: 'muted cal-empty' }, cal.empty)
        : h('ol', { class: 'agenda' }, cal.agenda.map(day => h('li', { class: `agenda-day is-${day.when}` },
          h('h3', { class: 'agenda-date' }, h('span', {}, day.heading), h('span', { class: 'chip' }, day.tag)),
          h('ul', { class: 'events' }, day.items.map(item => h('li', { class: `event is-${item.kind}${item.hue ? ` hue-${item.hue}` : ''}` },
            h('p', { class: 'event-title' }, item.title),
            item.text && h('p', { class: 'event-text' }, item.text),
            item.fact?.evidence.length > 0 && whyButton(item.name, item.fact, plan.revision),
          ))),
        ))),
      h('p', { class: 'cal-note' }, cal.covers),
    ].filter(Boolean));
  };
  draw();
  return h('section', { class: 'calendar', 'aria-labelledby': 'cal-title' },
    h('div', { class: 'cal-head' },
      h('h2', { id: 'cal-title' }, copy.calendar.heading),
      month,
      h('div', { class: 'cal-nav' },
        h('button', { type: 'button', class: 'round', 'aria-label': copy.calendar.earlier, onclick: () => go(-1) }, '‹'),
        h('button', { type: 'button', class: 'round', 'aria-label': copy.calendar.later, onclick: () => go(1) }, '›'),
      ),
    ),
    range,
    body,
  );
}

// The bell counts what is new for this plan until it is opened.
function renderBell(notes, revision) {
  const unread = store.get(readKey) === revision ? 0 : notes.items.length;
  bell.hidden = widgetOnly;
  bellCount.hidden = unread === 0;
  bellCount.textContent = String(unread);
  bell.setAttribute('aria-label', unread ? fill(copy.bell.unread, { count: unread }) : copy.bell.label);
  bell.onclick = () => {
    store.set(readKey, revision);
    renderBell(notes, revision);
    $('inbox-body').replaceChildren(...[
      notes.summary && h('p', { class: 'muted' }, notes.summary),
      notes.items.length === 0
        ? h('p', {}, copy.bell.none)
        : h('ul', { class: 'inbox' }, notes.items.map(note => h('li', { class: 'note-item' },
          h('div', { class: 'task-head' },
            h('span', { class: `chip${note.kind === 'alert' ? ' is-alert' : ''}` }, note.kind === 'alert' ? copy.bell.alert : copy.bell.change),
            h('a', { href: `#child-${note.ref}`, class: 'task-who', onclick: () => inbox.close() }, `${note.name} · ${note.label}`)),
          h('p', {}, note.text),
          note.was && h('p', { class: `muted${note.added ? ' is-new' : ''}` }, note.was),
        ))),
      h('a', { href: '#you', class: 'link-small', onclick: () => inbox.close() }, copy.alerts.heading),
    ].filter(Boolean));
    inbox.showModal();
  };
}

// The closing sentence a parent must not miss gets its own line. The words are unchanged.
function valueText(fact) {
  if (!fact.stress) return fact.text;
  const lead = fact.text.slice(0, -fact.stress.length).trimEnd();
  return h('span', {}, lead, ' ', h('strong', { class: 'stress' }, fact.stress));
}

const whyButton = (name, fact, revision) => h('button', {
  type: 'button', class: 'why', 'aria-label': `${copy.ui.why} ${name}, ${fact.label}`, onclick: () => openWhy(name, fact, revision),
}, copy.ui.why);

// One child's page: the answer, then every line with its Why?.
function renderChild(child, revision, index, fresh, updated = new Set()) {
  const tag = key => updated.has(key) && h('span', { class: 'updated' }, copy.changes.updated);
  return h('article', { id: `card-${child.ref}`, class: `card hue-${hueOf(index)}${fresh ? ' fresh' : ''}`, 'aria-labelledby': 'view-title' },
    h('span', { class: 'card-badge', 'aria-hidden': 'true' }, icon(child.tone, 20)),
    h('p', { class: 'stamp-row' }, h('span', { class: `stamp big${isSettled(child) ? '' : ' is-open'}` }, child.stamp), tag('action')),
    h('p', { class: 'reason' }, child.reason),
    child.next && h('p', { class: 'next' }, child.next),
    h('dl', { class: 'facts' }, child.facts.map(fact => h('div', {
      class: ['fact', fact.unknown && 'is-unknown', fact.muted && 'is-muted', fact.changed && 'is-changed', fact.conflict && 'is-conflict'].filter(Boolean).join(' '),
    },
    h('dt', {}, fact.label, tag(fact.key)),
    h('dd', {},
      // Changed text sits in an inline <mark> so the highlighter follows each wrapped line.
      h('span', { class: 'value' }, fact.changed ? h('mark', {}, fact.text) : valueText(fact)),
      fact.note && h('span', { class: `note${fact.strike ? ' strike' : ''}` }, fact.note),
      fact.caution && h('span', { class: 'note caution' }, fact.caution),
      fact.evidence.length > 0 && whyButton(child.name, fact, revision),
    )))));
}

function renderProfile(profile) {
  return h('div', { class: 'profile' },
    h('section', { class: 'panel', 'aria-labelledby': 'p-school' },
      h('h2', { id: 'p-school' }, copy.profile.school), h('p', {}, profile.school)),
    ...profile.children.map(child => h('section', { class: `panel is-child hue-${child.hue}`, 'aria-labelledby': `p-${child.ref}` },
      h('div', { class: 'card-head' }, h('span', { class: 'avatar', 'aria-hidden': 'true' }, child.initial),
        h('h2', { id: `p-${child.ref}` }, child.name, h('span', { class: 'grade' }, child.grade))),
      h('dl', { class: 'rows' }, child.rows.map(row => h('div', {}, h('dt', {}, row.label), h('dd', {}, row.value)))),
    )),
    renderAlertSetting(),
  );
}

// Device alerts: off until the parent turns them on, and only for a newer plan.
let poll = null;
const alertsOn = () => store.get(alertsKey) === true && 'Notification' in window && Notification.permission === 'granted';
function renderAlertSetting() {
  const box = h('section', { class: 'panel', 'aria-labelledby': 'p-alerts' },
    h('h2', { id: 'p-alerts' }, copy.alerts.heading), h('p', { class: 'muted' }, copy.alerts.explain));
  const status = h('p', { role: 'status' });
  box.append(status);
  if (!('Notification' in window)) { status.textContent = copy.alerts.unsupported; return box; }
  if (Notification.permission === 'denied') { status.textContent = copy.alerts.blocked; return box; }
  const on = alertsOn();
  status.textContent = on ? copy.alerts.on : copy.alerts.off;
  box.append(h('button', {
    type: 'button', class: 'btn', 'aria-pressed': String(on),
    onclick: async () => {
      if (on) store.set(alertsKey, false);
      else store.set(alertsKey, (await Notification.requestPermission()) === 'granted');
      schedule();
      box.replaceWith(renderAlertSetting());
    },
  }, on ? copy.alerts.turnOff : copy.alerts.turnOn));
  return box;
}
// While alerts are on and the page is open, check again every ten minutes.
function schedule() {
  clearInterval(poll);
  poll = alertsOn() ? setInterval(load, 10 * 60_000) : null;
}
// Only when the page is in the background: on screen, the bell already shows it.
function alertDevice(diff) {
  const note = deviceAlert(diff);
  if (!note || !alertsOn() || document.visibilityState === 'visible') return;
  try { new Notification(note.title, { body: note.body, tag: 'ksh-plan' }); } catch { /* the bell still shows it */ }
}

function renderError(error) {
  const message = describeError(error);
  meta.textContent = '';
  refresh.hidden = true; // the card's own Try again is the one retry while no plan is shown
  content.replaceChildren(h('article', { class: 'card problem', role: 'alert' },
    h('h2', {}, message.title),
    h('p', {}, message.detail),
    h('div', { class: 'actions' },
      message.retry && h('button', { type: 'button', class: 'btn', onclick: load }, copy.ui.retry),
      h('a', { class: 'btn ghost', href: school.site, target: '_blank', rel: 'noopener noreferrer' }, copy.ui.official),
    ),
  ));
}

// Footer line: which API answered and, for the demo's AWS shot, the request ID of the plan on screen.
function renderService() {
  $('service').replaceChildren(
    API_BASE ? fill(copy.ui.service, { host: new URL(API_BASE).host }) : '',
    shownRequestId ? h('span', { class: 'request-id' }, fill(copy.ui.requestId, { id: shownRequestId })) : '',
  );
}

// A note above the page. `reload` swaps Try again for a full page reload.
function renderBanner(text, { reload = false } = {}) {
  document.querySelector('.banner')?.remove();
  content.before(h('div', { class: 'banner', role: 'status' },
    h('p', {}, text),
    reload
      ? h('button', { type: 'button', class: 'btn small', onclick: () => location.reload() }, copy.ui.reload)
      : h('button', { type: 'button', class: 'btn small', onclick: load }, copy.ui.retry),
  ));
}

// One request per notice line and revision, shared by every Why?.
function evidence(revision, id) {
  const key = `${revision}/${id}`;
  if (!sources.has(key)) {
    const pending = fetchJson(`/revisions/${revision}/evidence/${encodeURIComponent(id)}`).then(r => validateEvidence(r.body, id));
    pending.catch(() => sources.delete(key));
    sources.set(key, pending);
  }
  return sources.get(key);
}

// Evidence always comes from the revision the parent is looking at.
function openWhy(name, fact, revision) {
  // Keep the caution with the line, so the sheet never reads more definite than the card.
  $('why-context').textContent = `${name} · ${fact.label}: ${mainLine(fact)}`;
  $('why-sources').replaceChildren(...fact.evidence.map(id => {
    // Each source has its own status line, so a failure is announced with the source it belongs to.
    const slot = h('section', { class: 'source' },
      h('p', { class: 'src-status visually-hidden', role: 'status' }),
      h('div', { class: 'src-body' }));
    loadSource(slot, id, revision);
    return slot;
  }));
  sheet.showModal();
}

async function loadSource(slot, id, revision) {
  const status = slot.querySelector('.src-status');
  const body = slot.querySelector('.src-body');
  status.textContent = '';
  slot.setAttribute('aria-busy', 'true');
  body.replaceChildren(h('p', { class: 'loading' }, copy.evidence.loading));
  try {
    const source = describeEvidence(await evidence(revision, id));
    body.replaceChildren(
      h('p', { class: 'src-title' }, source.title),
      h('p', { class: 'src-where' }, source.where),
      h('p', { class: 'src-summary' }, h('span', { class: 'src-label' }, copy.evidence.summaryLabel), ' ', source.summary),
      source.url && h('a', { class: 'btn', href: source.url, target: '_blank', rel: 'noopener noreferrer' },
        copy.evidence.open, h('span', { 'aria-hidden': 'true' }, ' ↗')),
    );
  } catch {
    status.textContent = copy.evidence.failed;
    body.replaceChildren(
      h('p', {}, copy.evidence.failed),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn small', onclick: () => loadSource(slot, id, revision) }, copy.ui.retry),
        h('a', { class: 'btn small ghost', href: school.site, target: '_blank', rel: 'noopener noreferrer' }, copy.ui.official),
      ),
    );
  } finally {
    slot.removeAttribute('aria-busy');
  }
}

for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click', () => button.closest('dialog').close());
for (const dialog of [sheet, inbox]) dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
window.addEventListener('hashchange', () => { calOffset = 0; if (shown) render({ focus: true }); });
refresh.addEventListener('click', load);
$('day').textContent = formatDate(request.day);
$('school').textContent = school.name;
renderService();
schedule();
load();
