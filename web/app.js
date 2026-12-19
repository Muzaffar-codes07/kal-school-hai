// Parent screen, v2: a family page, one page per child, and your details.
// Fetch the plan, render the page the address asks for, open the notice behind each line.
// All API text goes through textContent, never innerHTML.
import { API_BASE } from './config.js';
import { isReplayFamily, pupils, request, school } from './family.js';
import * as copy from './copy.js';
import {
  describeChild, describeError, describeHeader, describeNotifications, describeProfile, describeTasks,
  describeGenericWidget, describeWidget, deviceAlert, diffPlans, fill, formatDate, hueOf, isSettled, validatePlan,
} from './view.js';
import { h, icon } from './dom.js';
import { renderCalendar, resetCalendar } from './calendar.js';
import { fetchJson } from './api.js';
import { store, storedMap } from './store.js';
import { describeDayPhase, describePrepare, describeWidgetTodo, renderPrepare } from './prepare.js';
import { sample } from './sample.js';
import { renderSetup, useReplayFamily } from './setup.js';
import { sourceLines, whyButton } from './why.js';

const $ = id => document.getElementById(id);
const view = $('view');
const content = $('content');
const meta = $('meta');
const refresh = $('refresh');
const title = $('view-title');
const inbox = $('inbox');
const bell = $('bell');
const bellCount = $('bell-count');
// ?view=widget shows the widget alone, for a home screen or a phone widget later (#59).
const widgetOnly = new URLSearchParams(location.search).get('view') === 'widget';
document.documentElement.classList.toggle('widget-only', widgetOnly);

let latest = 0; // sequence number of the newest plan request
let shown = null; // the plan on screen
let landed = null; // the widget link whose section has been opened
let checkedAt = null;
let shownRequestId = null; // x-request-id of the reply on screen, when the API exposes it
let changes = null; // what changed at the newest revision, kept while that revision is on screen

const scope = `${API_BASE}:${school.id}:${request.day}`;
const seenKey = `ksh:seen:${scope}`; // the last plan shown, so a later visit can say what changed
const readKey = `ksh:read:${scope}`; // the revision whose notifications were opened
const shownKey = `ksh:shown:${scope}`; // { [ref]: revision } whose change a child's page has shown (#75)
const alertsKey = 'ksh:alerts'; // device alerts turned on
const shownMap = () => storedMap(shownKey);
// Hidden by default (#76): the widget page and alerts show names and answers only once the
// parent switches it on here, on a private screen.
const detailKey = 'ksh:widget-detail';
const widgetDetail = () => store.get(detailKey) === true;
const prepKeys = { ticks: `ksh:ticks:${scope}`, mine: `ksh:mine:${scope}` }; // the parent's own ticks and reminders (#74)
// How many things are left before school for each child: the widget shows only the count.
// The clock for #73's day phase. On this computer only, ?now=2026-01-21T09:30 (school time)
// previews a replay day; anywhere else the real clock is used, so the replay never shows one.
const isLocalHost = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
function nowForPhase() {
  const asked = new URLSearchParams(location.search).get('now');
  return isLocalHost && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(asked ?? '') ? new Date(`${asked}:00+05:30`) : new Date();
}
const phasesOf = (plan, views) => Object.fromEntries(views.map(v => [v.ref, describeDayPhase(v, sample[v.ref], plan.day, nowForPhase())?.text ?? null]));
const todoLists = (plan, views) => Object.fromEntries(views.map(v => [v.ref,
  describeWidgetTodo(describePrepare(v, sample[v.ref], { day: plan.day, ticks: storedMap(prepKeys.ticks), mine: storedMap(prepKeys.mine)[v.ref] }))]));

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
    if (fresh) resetCalendar();
    const diff = diffPlans(shown ?? store.get(seenKey), plan, pupils);
    if (diff) changes = diff;
    else if (changes?.toRevision !== plan.revision) changes = null;
    shown = plan;
    shownRequestId = requestId;
    checkedAt = new Date();
    store.set(seenKey, { revision: plan.revision, children: plan.children });
    document.querySelector('.banner')?.remove(); // a good check clears "couldn't check again"
    if (diff) alertDevice(diff);
    // The same revision again: only say when it was checked, so a reminder being typed or
    // a focused control is never rebuilt under the parent's hands.
    if (fresh) render({ fresh });
    else renderMeta(describeHeader(plan), false);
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
  let hash = '';
  try { hash = decodeURIComponent(location.hash.slice(1)); } catch { /* a malformed link opens the family page */ }
  if (hash === 'you') return { page: 'you' };
  // child-K, or child-K/prepare/2026-01-21 from the widget's list (#74): an opaque ref, a
  // section and a date, never a name. A child no longer set up opens the family page.
  const [target, section, day] = hash.split('/');
  const ref = target.startsWith('child-') ? target.slice(6) : null;
  if (!pupils.some(p => p.ref === ref)) return { page: 'family' };
  return section === 'prepare' ? { page: 'child', ref, section, day: /^\d{4}-\d{2}-\d{2}$/.test(day ?? '') ? day : null } : { page: 'child', ref };
}

// From the widget alone, a child's row opens the whole page at that child.
function childHref(ref, section) {
  const hash = section ? `child-${ref}/${section}` : `child-${ref}`;
  if (!widgetOnly) return `#${hash}`;
  const url = new URL(location.href);
  url.searchParams.delete('view');
  url.hash = hash;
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
  const why = (name, fact) => whyButton(name, fact, plan.revision);
  renderService();
  if (!widgetOnly) renderPeople(at); // the widget page never holds names it doesn't show
  renderBell(describeNotifications(changes, tasks), plan.revision, formatDate(plan.day, 'short'));
  refresh.hidden = false;
  renderMeta(header, fresh);
  document.body.dataset.page = at.page;
  if (widgetOnly) {
    const widget = describeWidget(plan, views, shownMap(), todoLists(plan, views), phasesOf(plan, views));
    content.replaceChildren(widgetDetail() ? renderWidget(widget) : renderGenericWidget(describeGenericWidget(widget)));
  } else if (at.page === 'child') {
    const index = pupils.findIndex(p => p.ref === at.ref);
    const child = views[index];
    setTitle(child.name, `${child.grade} · ${header.day}`);
    const updated = new Set(changes?.children.find(c => c.ref === child.ref)?.items.map(item => item.key));
    content.replaceChildren(
      renderChild(child, plan.revision, index, fresh, updated),
      at.day && at.day !== plan.day && h('p', { class: 'stale-link', role: 'status' }, fill(copy.widget.staleLink, { link: formatDate(at.day, 'short'), day: formatDate(plan.day, 'short') })),
      renderPrepare(child, sample[child.ref], { day: plan.day, keys: prepKeys, site: school.site }),
      renderCalendar(plan, views, child.ref, why));
    markShown(child, plan.revision);
  } else if (at.page === 'you') {
    setTitle(copy.profile.heading, isReplayFamily ? copy.profile.intro : copy.profile.introOwn);
    content.replaceChildren(renderProfile(describeProfile(pupils, school)));
  } else {
    setTitle(header.day, school.name);
    // Phone and narrow screens: what to act on comes before the calendar. Wide screens place them by grid area.
    content.replaceChildren(renderWidget(describeWidget(plan, views, shownMap(), todoLists(plan, views), phasesOf(plan, views))), renderTasks(tasks, plan.revision, formatDate(plan.day, 'short')), renderCalendar(plan, views, null, why));
  }
  // Opened from the widget's list: go to Before school once, not on every redraw.
  if (at.section === 'prepare' && landed !== location.hash) {
    landed = location.hash;
    const target = $('prep-title');
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.closest('section').scrollIntoView({ block: 'start' });
  } else if (focus) title.focus();
}

// The widget's change mark clears once this child's page has been on screen at this revision.
// Another child's page, or an older revision, leaves it (#75).
function markShown(child, revision) {
  if (document.hidden || !child.facts.some(fact => fact.changed)) return;
  const seen = shownMap();
  if (seen[child.ref] !== revision) store.set(shownKey, { ...seen, [child.ref]: revision });
}

function renderMeta(header, fresh) {
  meta.replaceChildren(
    h('span', {}, header.basis),
    // A recheck that finds the same plan says so; otherwise it would look as if nothing happened.
    h('span', { class: `checked${fresh ? '' : ' is-same'}` },
      fill(fresh ? copy.header.checked : copy.header.checkedSame, { time: clock(checkedAt) })),
  );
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
    h('ul', { class: 'widget-kids' }, widget.children.map(kid => h('li', { class: 'kid-item' },
      h('a', { class: `kid hue-${kid.hue}${kid.todo ? ' has-list' : ''}`, href: childHref(kid.ref) },
        h('span', { class: 'avatar', 'aria-hidden': 'true' }, kid.initial),
        h('span', { class: 'kid-top' },
          h('span', { class: 'kid-name' }, kid.name, h('span', { class: 'visually-hidden' }, `, ${kid.grade}:`)),
          h('span', { class: `stamp${kid.settled ? '' : ' is-open'}` }, kid.stamp),
        ),
        h('span', { class: 'kid-line' }, kid.line),
        kid.phase && h('span', { class: 'kid-phase' }, kid.phase, h('span', { class: 'muted' }, ` · ${copy.phase.sample}`)),
        kid.changes.map(change => h('span', { class: 'kid-change' },
          h('span', { class: 'chip is-alert' }, copy.widget.changed), ' ',
          h('strong', {}, `${change.label}: `), change.text)),
        h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'),
      ),
      // Its own link, to Before school for that day (#74). Ticks stay on the child's page.
      kid.todo && h('a', { class: 'kid-list', href: childHref(kid.ref, `prepare/${widget.day}`) },
        h('span', { class: 'visually-hidden' }, `${fill(copy.widget.list, { name: kid.name })}: `),
        h('span', { class: 'kid-list-head' }, kid.todo.heading,
          kid.todo.school.length > 0 && h('span', { class: 'chip is-sample' }, copy.widget.sample)),
        h('ul', {},
          kid.todo.school.map(text => h('li', {}, text)),
          kid.todo.yours && h('li', { class: 'is-yours' }, kid.todo.yours)),
        kid.todo.more && h('span', { class: 'kid-more' }, kid.todo.more),
        h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')),
    ))),
    h('p', { class: 'widget-basis' }, widget.basis),
  );
}

// The widget page with details hidden: one line and one way into the app (#76).
function renderGenericWidget(widget) {
  const url = new URL(location.href);
  url.searchParams.delete('view');
  url.hash = 'family';
  return h('article', { class: 'widget', 'aria-labelledby': 'widget-label' },
    h('div', { class: 'widget-head' },
      h('span', { class: 'icon-dot', 'aria-hidden': 'true' }, icon('day')),
      h('h2', { class: 'widget-label', id: 'widget-label' }, copy.widget.label),
      h('span', { class: 'widget-date' }, widget.date)),
    h('a', { class: 'kid is-generic', href: url.href },
      h('span', { class: 'kid-line' }, widget.line),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')));
}

// Everything to act on or check, for everyone, in one list. Alerts first.
// Every surface names the day it is about (#59).
const dated = (text, date) => [text, ' ', h('span', { class: 'h-date' }, date)];

function renderTasks(tasks, revision, date) {
  return h('section', { class: 'tasks', 'aria-labelledby': 'tasks-title' },
    h('h2', { id: 'tasks-title' }, ...dated(copy.tasks.heading, date)),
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

// The bell counts what is new for this plan until it is opened.
function renderBell(notes, revision, date) {
  const unread = store.get(readKey) === revision ? 0 : notes.items.length;
  bell.hidden = widgetOnly;
  bellCount.hidden = unread === 0;
  bellCount.textContent = String(unread);
  bell.setAttribute('aria-label', unread ? fill(copy.bell.unread, { count: unread }) : copy.bell.label);
  bell.onclick = () => {
    store.set(readKey, revision);
    renderBell(notes, revision, date);
    $('inbox-title').replaceChildren(...dated(copy.bell.heading, date));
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
      fact.evidence.length > 0 && [sourceLines(fact, revision), whyButton(child.name, fact, revision)],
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
    renderSetup(),
    renderAlertSetting(),
    renderPrivacySetting(),
    renderClearDevice(),
  );
}

// Names and answers on the widget page: on unless the parent hides them (#76).
function renderPrivacySetting() {
  const on = widgetDetail();
  const box = h('section', { class: 'panel', 'aria-labelledby': 'p-privacy' },
    h('h2', { id: 'p-privacy' }, copy.privacy.heading),
    h('p', { class: 'muted' }, copy.privacy.explain),
    h('p', { role: 'status' }, on ? copy.privacy.on : copy.privacy.off));
  box.append(h('button', {
    type: 'button', class: 'btn', // the label says what a tap does; the status line says the state
    onclick: () => { store.set(detailKey, !on); const next = renderPrivacySetting(); box.replaceWith(next); next.querySelector('button').focus(); },
  }, on ? copy.privacy.hide : copy.privacy.show));
  return box;
}

// Everything this app keeps in the browser goes, after a second tap (#61, #76).
function renderClearDevice() {
  const status = h('p', { role: 'status' });
  const actions = h('div', { class: 'actions' });
  const ask = () => {
    const yes = h('button', { type: 'button', class: 'btn', onclick: () => {
      let done = true;
      try {
        for (const key of Object.keys(localStorage)) if (key.startsWith('ksh:')) localStorage.removeItem(key);
      } catch { done = false; } // storage blocked: nothing was kept in the first place
      schedule();
      render(); // every panel on this page now shows the cleared settings
      const panel = document.querySelector('[aria-labelledby="p-device"]');
      panel.querySelector('[role="status"]').textContent = done ? copy.privacy.cleared : copy.privacy.blocked;
      panel.querySelector('button').focus();
    } }, copy.privacy.confirm);
    actions.replaceChildren(yes, h('button', { type: 'button', class: 'btn ghost', onclick: () => { actions.replaceChildren(start()); actions.querySelector('button').focus(); } }, copy.privacy.cancel));
    yes.focus();
  };
  const start = () => h('button', { type: 'button', class: 'btn ghost', onclick: ask }, copy.privacy.clear);
  actions.append(start());
  return h('section', { class: 'panel', 'aria-labelledby': 'p-device' },
    h('h2', { id: 'p-device' }, copy.privacy.device),
    h('p', { class: 'muted' }, copy.privacy.deviceExplain),
    actions, status);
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
    type: 'button', class: 'btn',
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
  const note = deviceAlert(diff, shown?.day, widgetDetail()); // no names when the parent hid them (#76)
  if (!note || !alertsOn() || document.visibilityState === 'visible') return;
  try { new Notification(note.title, { body: note.body, tag: 'ksh-plan' }); } catch { /* the bell still shows it */ }
}

function renderError(error) {
  // A family set up on this device that the replay doesn't cover gets the real reason (#61).
  const notCovered = !isReplayFamily && error?.status === 422;
  const message = notCovered ? { title: copy.setup.notCoveredTitle, detail: copy.setup.notCovered, retry: false } : describeError(error);
  meta.textContent = '';
  refresh.hidden = true; // the card's own Try again is the one retry while no plan is shown
  content.replaceChildren(h('article', { class: 'card problem', role: 'alert' },
    h('h2', {}, message.title),
    h('p', {}, message.detail),
    h('div', { class: 'actions' },
      !isReplayFamily && h('button', { type: 'button', class: 'btn', onclick: useReplayFamily }, copy.setup.useReplay),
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

for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click', () => button.closest('dialog').close());
for (const dialog of [$('why'), inbox]) dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
window.addEventListener('hashchange', () => { resetCalendar(); if (shown) render({ focus: true }); });
// A child's page seen, or a tick made, in another tab updates a widget left open here.
window.addEventListener('storage', event => { if ([shownKey, prepKeys.ticks, prepKeys.mine, detailKey, null].includes(event.key) && shown && (widgetOnly || route().page === 'family')) render(); });
document.addEventListener('visibilitychange', () => {
  const at = route();
  if (!document.hidden && shown && !widgetOnly && at.page === 'child') {
    const pupil = pupils.find(p => p.ref === at.ref);
    markShown(describeChild(shown.children.find(c => c.ref === at.ref), pupil), shown.revision);
  }
});
refresh.addEventListener('click', load);
// "Skip to the plan" moves focus; changing the address would leave a child's page.
document.querySelector('.skip')?.addEventListener('click', event => { event.preventDefault(); title.focus(); });
$('day').textContent = formatDate(request.day);
if (!isReplayFamily) document.querySelector('.tape').textContent = copy.setup.tape;
$('school').textContent = school.name;
renderService();
schedule();
load();
// A widget page left open moves on through the day (#73). Only the widget page: elsewhere a
// redraw could take focus from the parent.
if (widgetOnly) setInterval(() => { if (shown && !document.hidden) render(); }, 60_000);
