// Parent screen: fetch the plan, render each child, open the notice behind each fact.
// All API text goes through textContent, never innerHTML.
import { API_BASE } from './config.js';
import { pupils, request, school } from './family.js';
import * as copy from './copy.js';
import {
  ApiError, citedClauses, describeChild, describeError, describeEvidence, describeHeader,
  describeNotices, describeTiles, describeWeek, describeWidget, diffPlans, fill, formatDate,
  hueOf, isSettled, mainLine, validateEvidence, validatePlan,
} from './view.js';

const root = `${API_BASE}/v1/schools/${school.id}`;
const $ = id => document.getElementById(id);
const main = $('plan');
const meta = $('meta');
const dayEl = $('day');
const refresh = $('refresh');
const sheet = $('why');
const widgetEl = $('widget');
const tilesEl = $('tiles');
const weekEl = $('week');
const noticesEl = $('notices');
// ?view=widget shows the widget alone, for a home screen or a phone widget later (#59).
const widgetOnly = new URLSearchParams(location.search).get('view') === 'widget';
document.documentElement.classList.toggle('widget-only', widgetOnly);

let latest = 0; // sequence number of the newest plan request
let shown = null; // the plan on screen
let checkedAt = null;
let shownRequestId = null; // x-request-id of the reply on screen, when the API exposes it
let changes = null; // what changed at the newest revision, kept while that revision is on screen
const sources = new Map(); // `${revision}/${clauseId}` -> Promise<evidence record>

// The last plan this browser showed, so a later visit can say what changed since then.
// Holds only the fictional replay plan. Storage can be blocked, so every access is guarded.
const seenKey = `ksh:seen:${API_BASE}:${school.id}:${request.day}`;
function readSeen() {
  try {
    return JSON.parse(localStorage.getItem(seenKey));
  } catch {
    return null;
  }
}
function writeSeen(plan) {
  try {
    localStorage.setItem(seenKey, JSON.stringify({ revision: plan.revision, children: plan.children }));
  } catch {
    // Not remembering is fine: the page just won't compare across visits.
  }
}

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter(child => child != null && child !== false));
  return el;
}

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

const getJson = async (path, init) => (await fetchJson(path, init)).body;

// No-break space, so "3:00 pm" never splits across lines.
const clock = date => date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '\u00a0');

function setBusy(busy) {
  refresh.disabled = busy;
  refresh.classList.toggle('is-busy', busy);
  main.setAttribute('aria-busy', String(busy));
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
    const diff = diffPlans(shown ?? readSeen(), plan, pupils);
    if (diff) changes = diff;
    else if (changes?.toRevision !== plan.revision) changes = null;
    shown = plan;
    shownRequestId = requestId;
    checkedAt = new Date();
    writeSeen(plan);
    renderPlan(plan, fresh);
  } catch (error) {
    if (seq !== latest) return;
    if (shown) renderBanner(fill(copy.ui.refreshFailed, { time: clock(checkedAt) }));
    else renderError(error);
  } finally {
    if (seq === latest) setBusy(false);
  }
}

// Small inline icons. Decorative: every status is also in words.
const ICONS = {
  go: 'M4 20V9l8-5 8 5v11M9 20v-6h6v6',
  test: 'M5 19h14M7 15l8.5-8.5a2.1 2.1 0 0 1 3 3L10 18H7z',
  hybrid: 'M3 17h18M5 17V6h14v11M9 21h6',
  check: 'M9.2 9a3 3 0 1 1 4.3 2.7c-.9.5-1.5 1.2-1.5 2.3M12 18h.01',
  day: 'M4 7h16v13H4zM4 11h16M8 3v4M16 3v4',
};
const icon = (name, size = 18) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name] ?? ICONS.check);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
};

const skeleton = () => h('div', { class: 'skeleton', 'aria-hidden': 'true' },
  h('span', { class: 'bar-s w35' }), h('span', { class: 'bar-s w60 tall' }), h('span', { class: 'bar-s w90' }), h('span', { class: 'bar-s w80' }));

function renderPending() {
  meta.textContent = copy.header.checking;
  widgetEl.replaceChildren(skeleton());
  main.replaceChildren(...pupils.map(skeleton));
}

function renderPlan(plan, fresh) {
  const header = describeHeader(plan);
  renderService();
  dayEl.textContent = header.day;
  refresh.hidden = false;
  meta.replaceChildren(
    h('span', {}, header.basis),
    // A recheck that finds the same plan says so; otherwise it would look as if nothing happened.
    h('span', { class: `checked${fresh ? '' : ' is-same'}` },
      fill(fresh ? copy.header.checked : copy.header.checkedSame, { time: clock(checkedAt) })),
  );
  const views = pupils.map(pupil => describeChild(plan.children.find(c => c.ref === pupil.ref), pupil));
  widgetEl.replaceChildren(renderWidget(describeWidget(plan, views), fresh));
  widgetEl.setAttribute('aria-busy', 'false');
  tilesEl.replaceChildren(renderTiles(describeTiles(views)));
  weekEl.replaceChildren(...renderWeek(describeWeek(plan, views), plan.revision));
  const cards = views.map((view, i) => {
    const updated = new Set(changes?.children.find(c => c.ref === view.ref)?.items.map(item => item.key));
    return h('li', {}, renderChild(view, plan.revision, i, fresh, updated));
  });
  // Checking again on the same revision keeps an open What changed panel open.
  const keepOpen = !fresh && Boolean(main.querySelector('details.changes')?.open);
  main.replaceChildren(...(changes ? [renderChanges(changes, keepOpen)] : []), h('ol', { class: 'timeline' }, cards));
  if (fresh) loadNotices(plan);
}

// The first thing on a phone. The whole card opens the full plan; the pill says so.
function renderWidget(widget, fresh) {
  return h('article', { class: `widget${fresh ? ' fresh' : ''}`, 'aria-labelledby': 'widget-label' },
    h('div', { class: 'widget-head' },
      h('span', { class: 'icon-dot' }, icon('day')),
      h('span', { class: 'widget-label', id: 'widget-label' }, copy.widget.label),
      h('span', { class: 'widget-date' }, widget.date),
    ),
    h('ul', { class: 'widget-kids' }, widget.children.map(kid => h('li', { class: `kid hue-${kid.hue}` },
      h('span', { class: 'avatar', 'aria-hidden': 'true' }, kid.initial),
      h('span', { class: 'kid-top' },
        h('span', { class: 'kid-name' }, kid.name, h('span', { class: 'visually-hidden' }, `, ${kid.grade}:`)),
        h('span', { class: `stamp${kid.settled ? '' : ' is-open'}` }, kid.stamp),
      ),
      h('span', { class: 'kid-line' }, kid.line),
    ))),
    h('div', { class: 'widget-foot' },
      h('span', { class: 'widget-basis' }, widget.basis),
      h('a', { class: 'widget-open', href: fullPlanHref(), 'aria-label': widget.openLabel, onclick: openFullPlan },
        copy.widget.open, h('span', { 'aria-hidden': 'true' }, '→')),
    ),
  );
}

// From the widget alone (?view=widget) the link opens the whole page; otherwise it jumps down.
function fullPlanHref() {
  if (!widgetOnly) return '#plan-title';
  const url = new URL(location.href);
  url.searchParams.delete('view');
  url.hash = 'plan-title';
  return url.href;
}
function openFullPlan(event) {
  if (widgetOnly) return;
  event.preventDefault();
  const title = $('plan-title');
  title.scrollIntoView({ block: 'start' });
  title.focus({ preventScroll: true });
}

function renderTiles(tiles) {
  return h('section', { 'aria-labelledby': 'tiles-title' },
    h('h2', { id: 'tiles-title', class: 'visually-hidden' }, copy.tiles.heading),
    h('ul', { class: 'tiles' }, tiles.map(tile => h('li', { class: `tile t-${tile.key}` },
      h('b', {}, String(tile.count)), h('span', {}, tile.label)))),
  );
}

function renderWeek(week, revision) {
  if (!week) return [];
  return [
    h('p', { class: 'week-month' }, week.month),
    h('ol', { class: 'strip' }, week.days.map(day => h('li', {
      class: [day.plan && 'is-plan', day.marks.length && 'is-marked', !day.marks.length && 'is-quiet'].filter(Boolean).join(' '),
      'aria-current': day.plan ? 'date' : null,
    },
    h('span', { class: 'wd', 'aria-hidden': 'true' }, day.weekday),
    h('span', { class: 'dn', 'aria-hidden': 'true' }, day.date),
    h('span', { class: 'visually-hidden' }, day.long),
    h('span', { class: 'marks', 'aria-hidden': 'true' }, day.marks.map(m => h('i', { class: `hue-${m.hue}` })))))),
    h('p', { class: 'week-note' }, week.covers),
    week.coming.length > 0 && h('h3', { class: 'visually-hidden' }, copy.week.coming),
    week.coming.length > 0 && h('ul', { class: 'coming' }, week.coming.map(item => h('li', { class: `hue-${item.hue}` },
      h('span', { class: 'when' }, item.when),
      h('div', {},
        h('p', {}, h('strong', {}, `${item.name} · ${item.label}: `), item.text),
        item.fact.evidence.length > 0 && h('button', {
          type: 'button', class: 'why', 'aria-label': `${copy.ui.why} ${item.name}, ${item.label}`,
          onclick: () => openWhy(item.name, item.fact, revision),
        }, copy.ui.why),
      ),
    ))),
  ].filter(Boolean);
}

// The closing sentence a parent must not miss gets its own line. The words are unchanged.
function valueText(fact) {
  if (!fact.stress) return fact.text;
  const lead = fact.text.slice(0, -fact.stress.length).trimEnd();
  return h('span', {}, lead, ' ', h('strong', { class: 'stress' }, fact.stress));
}

// Folded by default so each child's answer stays near the top; the cards tag what changed.
function renderChanges(diff, open = false) {
  if (diff.nothing) {
    return h('section', { class: 'changes', 'aria-labelledby': 'changes-title' },
      h('h2', { id: 'changes-title' }, copy.changes.heading),
      h('p', { class: 'changes-since' }, diff.since),
      h('p', { class: 'changes-none' }, diff.nothing),
    );
  }
  return h('details', { class: 'changes', open },
    h('summary', {},
      h('h2', {}, copy.changes.heading),
      h('span', { class: 'changes-since' }, diff.summary),
    ),
    diff.children.map(child => h('div', { class: 'changes-child' },
      h('h3', {}, child.name),
      h('ul', {}, child.items.map(item => h('li', {},
        h('span', { class: 'changes-label' }, item.label),
        h('span', { class: 'changes-to' }, item.to),
        h('span', { class: `changes-from${item.added ? ' is-new' : ''}` }, fill(copy.changes.was, { from: item.from })),
      ))),
    )),
    // The slip has no Why? buttons of its own, so point to the cards (B, #7).
    h('p', { class: 'changes-hint' }, copy.changes.hint),
  );
}

function renderChild(view, revision, index, fresh, updated = new Set()) {
  const tag = key => updated.has(key) && h('span', { class: 'updated' }, copy.changes.updated);
  return h('article', {
    id: `card-${view.ref}`,
    class: `card hue-${hueOf(index)} tone-${view.tone}${fresh ? ' fresh' : ''}`,
    style: `--i:${index + 1}`,
    'aria-labelledby': `name-${view.ref}`,
  },
  h('span', { class: 'card-badge', 'aria-hidden': 'true' }, icon(view.tone, 20)),
  h('div', { class: 'card-head' },
    h('span', { class: 'avatar', 'aria-hidden': 'true' }, view.name.slice(0, 1).toUpperCase()),
    h('h3', { id: `name-${view.ref}` }, view.name, h('span', { class: 'grade' }, view.grade)),
  ),
  h('p', { class: 'stamp-row' }, h('span', { class: `stamp${isSettled(view) ? '' : ' is-open'}` }, view.stamp), tag('action')),
  h('p', { class: 'reason' }, view.reason),
  view.next && h('p', { class: 'next' }, view.next),
  h('dl', { class: 'facts' }, view.facts.map(fact => h('div', {
    class: ['fact', fact.unknown && 'is-unknown', fact.muted && 'is-muted', fact.changed && 'is-changed', fact.conflict && 'is-conflict'].filter(Boolean).join(' '),
  },
  h('dt', {}, fact.label, tag(fact.key)),
  h('dd', {},
    // Changed text sits in an inline <mark> so the highlighter follows each wrapped line.
    h('span', { class: 'value' }, fact.changed ? h('mark', {}, fact.text) : valueText(fact)),
    fact.note && h('span', { class: `note${fact.strike ? ' strike' : ''}` }, fact.note),
    fact.caution && h('span', { class: 'note caution' }, fact.caution),
    fact.evidence.length > 0 && h('button', {
      type: 'button',
      class: 'why',
      'aria-label': `${copy.ui.why} ${view.name}, ${fact.label}`,
      onclick: () => openWhy(view.name, fact, revision),
    }, copy.ui.why),
  )))));
}

// The notices this plan cites, loaded once per revision through the same cache as Why?.
let noticesFor = null;
async function loadNotices(plan) {
  const revision = plan.revision;
  if (noticesFor === revision) return;
  noticesFor = revision;
  const ids = citedClauses(plan);
  if (!ids.length) return noticesEl.replaceChildren(h('p', { class: 'muted' }, copy.notices.none));
  noticesEl.replaceChildren(h('p', { class: 'muted' }, copy.notices.loading));
  const settled = await Promise.allSettled(ids.map(id => evidence(revision, id)));
  if (noticesFor !== revision) return;
  const records = settled.filter(r => r.status === 'fulfilled').map(r => r.value);
  if (!records.length) {
    noticesFor = null;
    return noticesEl.replaceChildren(h('p', { class: 'muted' }, copy.notices.failed));
  }
  noticesEl.replaceChildren(...describeNotices(records).map(notice => h('article', { class: 'notice' },
    h('h3', { class: 'notice-head' },
      h('span', { class: 'visually-hidden' }, notice.title),
      h('span', { class: 'icon-dot', 'aria-hidden': 'true' }, icon('day', 16)),
      h('span', { 'aria-hidden': 'true' }, copy.notices.kind),
      h('span', { class: 'notice-date', 'aria-hidden': 'true' }, notice.date)),
    h('ul', {}, notice.summaries.map(text => h('li', {}, text))),
    notice.url && h('a', { class: 'btn small', href: notice.url, target: '_blank', rel: 'noopener noreferrer' },
      copy.evidence.open, h('span', { 'aria-hidden': 'true' }, ' ↗')),
  )), ...(records.length < ids.length ? [h('p', { class: 'muted' }, copy.notices.failed)] : []));
}

function evidence(revision, id) {
  const key = `${revision}/${id}`;
  if (!sources.has(key)) {
    const pending = getJson(`/revisions/${revision}/evidence/${encodeURIComponent(id)}`).then(record => validateEvidence(record, id));
    pending.catch(() => sources.delete(key));
    sources.set(key, pending);
  }
  return sources.get(key);
}

function renderError(error) {
  const message = describeError(error);
  meta.textContent = '';
  refresh.hidden = true; // the card's own Try again is the one retry while no plan is shown
  widgetEl.setAttribute('aria-busy', 'false');
  main.replaceChildren();
  widgetEl.replaceChildren(h('article', { class: 'widget problem', role: 'alert' },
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

// A note above the plan on screen. `reload` swaps Try again for a full page reload.
function renderBanner(text, { reload = false } = {}) {
  document.querySelector('.banner')?.remove();
  widgetEl.before(h('div', { class: 'banner', role: 'status' },
    h('p', {}, text),
    reload
      ? h('button', { type: 'button', class: 'btn small', onclick: () => location.reload() }, copy.ui.reload)
      : h('button', { type: 'button', class: 'btn small', onclick: load }, copy.ui.retry),
  ));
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

$('why-close').addEventListener('click', () => sheet.close());
sheet.addEventListener('click', event => { if (event.target === sheet) sheet.close(); });
refresh.addEventListener('click', load);
dayEl.textContent = formatDate(request.day);
$('school').textContent = school.name;
renderService();
load();
