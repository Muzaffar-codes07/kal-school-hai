// Parent screen: fetch the plan, render each child, open the notice behind each fact.
// All API text goes through textContent, never innerHTML.
import { API_BASE } from './config.js';
import { pupils, request, school } from './family.js';
import * as copy from './copy.js';
import {
  ApiError, describeChild, describeError, describeEvidence, describeHeader,
  diffPlans, fill, formatDate, mainLine, validateEvidence, validatePlan,
} from './view.js';

const root = `${API_BASE}/v1/schools/${school.id}`;
const $ = id => document.getElementById(id);
const main = $('plan');
const meta = $('meta');
const dayEl = $('day');
const refresh = $('refresh');
const sheet = $('why');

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

function renderPending() {
  meta.textContent = copy.header.checking;
  main.replaceChildren(...pupils.map(() => h('article', { class: 'card skeleton', 'aria-hidden': 'true' },
    h('span', { class: 'bar w35' }),
    h('span', { class: 'bar w60 tall' }),
    h('span', { class: 'bar w90' }),
    h('span', { class: 'bar w75' }),
    h('span', { class: 'bar w80' }),
  )));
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
  const cards = views.map((view, i) => {
    const updated = new Set(changes?.children.find(c => c.ref === view.ref)?.items.map(item => item.key));
    return renderChild(view, plan.revision, i, fresh, updated);
  });
  // Checking again on the same revision keeps an open What changed panel open.
  const keepOpen = !fresh && Boolean(main.querySelector('details.changes')?.open);
  main.replaceChildren(renderGlance(views), ...(changes ? [renderChanges(changes, keepOpen)] : []), ...cards);
}

// Every child's answer before the details: on a phone the second card starts below the fold.
function renderGlance(views) {
  const [before, after] = copy.ui.whyHint.split('{why}');
  return h('nav', { class: 'glance', 'aria-label': copy.ui.glance },
    h('ul', {}, views.map(view => h('li', {},
      h('a', { class: `glance-item tone-${view.tone}`, href: `#card-${view.ref}`, onclick: () => arrive(view.ref) },
        h('span', { class: 'glance-name' }, view.name),
        h('span', { class: 'glance-stamp' }, view.stamp),
      ),
    ))),
    h('p', { class: 'glance-hint' }, before, h('strong', {}, copy.ui.why), after),
  );
}

// The closing sentence a parent must not miss gets its own line. The words are unchanged.
function valueText(fact) {
  if (!fact.stress) return fact.text;
  const lead = fact.text.slice(0, -fact.stress.length).trimEnd();
  return h('span', {}, lead, ' ', h('strong', { class: 'stress' }, fact.stress));
}

// After a jump from the glance strip, mark the card briefly so the eye lands on it.
function arrive(ref) {
  const card = $(`card-${ref}`);
  if (!card) return;
  card.classList.remove('arrived');
  void card.offsetWidth; // restart the ring on a second tap
  card.classList.add('arrived');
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
    class: `card tone-${view.tone}${fresh ? ' fresh' : ''}`,
    style: `--i:${index}`,
    'aria-labelledby': `name-${view.ref}`,
  },
  h('h2', { id: `name-${view.ref}` }, view.name, h('span', { class: 'grade' }, view.grade)),
  h('p', { class: 'stamp-row' }, h('span', { class: 'stamp' }, view.stamp), tag('action')),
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

function renderError(error) {
  const message = describeError(error);
  meta.textContent = '';
  refresh.hidden = true; // the card's own Try again is the one retry while no plan is shown
  main.replaceChildren(h('article', { class: 'card tone-check problem', role: 'alert' },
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
  main.querySelector('.banner')?.remove();
  main.prepend(h('div', { class: 'banner', role: 'status' },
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
  const key = `${revision}/${id}`;
  const status = slot.querySelector('.src-status');
  const body = slot.querySelector('.src-body');
  status.textContent = '';
  slot.setAttribute('aria-busy', 'true');
  body.replaceChildren(h('p', { class: 'loading' }, copy.evidence.loading));
  try {
    if (!sources.has(key)) {
      sources.set(key, getJson(`/revisions/${revision}/evidence/${encodeURIComponent(id)}`)
        .then(record => validateEvidence(record, id)));
    }
    const source = describeEvidence(await sources.get(key));
    body.replaceChildren(
      h('p', { class: 'src-title' }, source.title),
      h('p', { class: 'src-where' }, source.where),
      h('p', { class: 'src-summary' }, h('span', { class: 'src-label' }, copy.evidence.summaryLabel), ' ', source.summary),
      source.url && h('a', { class: 'btn', href: source.url, target: '_blank', rel: 'noopener noreferrer' },
        copy.evidence.open, h('span', { 'aria-hidden': 'true' }, ' ↗')),
    );
  } catch {
    sources.delete(key);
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
