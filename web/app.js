// Parent screen, v2: a family page, one page per child, and your details.
// Fetch the plan, render the page the address asks for, open the notice behind each line.
// All API text goes through textContent, never innerHTML.
import { API_BASE } from './config.js';
import { isReplayFamily, pupils as apiPupils, request as apiRequest, school, FAMILY_KEY } from './family.js';
import * as copy from './copy.js';
import {
  describeChild, describeError, describeHeader, describeNotifications, describeProfile, describeTasks,
  ageOf, changeId, describeGenericWidget, describeWidget, deviceAlert, diffPlans, fill, formatDate, hueOf, isSettled, mergeMarks, validatePlan,
} from './view.js';
import { fold, renderHome, renderReports, schoolAnswer } from './home.js';
import { h, icon } from './dom.js';
import { checkedDate, dateRequest, replayOutlook } from './outlook.js';
import { renderCalendar, resetCalendar } from './calendar.js';
import { fetchJson } from './api.js';
import { store, storedMap } from './store.js';
import { describeDayStatus, replayClock } from './status.js';
import { clock12, describeDayPhase, describePrepare, describeWidgetTodo, relativeDay, renderPrepare, schoolClock, travelHistory } from './prepare.js';
import { sample, sampleAdvice, sampleTravel, sampleFeeds, sampleNoticeIndex, sampleSources, sampleStatus } from './sample.js';
import { freshness } from './travel.js';
import { dayState, actionCentre } from './day.js';
import { following, household, householdKey, historyKey, localView, logKey, renderHousehold, renderLog, renderSummary, upcoming } from './household.js';
import { nextPreparation } from './nextday.js';
import { renderForward } from './forward.js';
import { adviceFromPlan, carriesAdvice, describeAdvice, hiddenToday, renderSources } from './advice.js';
import { describeFinal, loadPrefs, mayAlert, renderFinal } from './final.js';
import { renderDrafts } from './drafts.js';
import { useReplayFamily } from './setup.js';
import { alertsOn, detailKey, renderProfile, widgetDetail } from './settings.js';
import { dated, renderGenericWidget, renderTasks, renderUnknownWidget, renderWidget } from './widget.js';
import { sourceLines, whyButton } from './why.js';
import { applySeason } from './season.js';
import { renderAreaMap } from './map.js';
import { describeContext, headsUps, renderContext, widgetNote } from './context.js';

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
if (widgetOnly) document.querySelector('link[rel="manifest"]')?.setAttribute('href', 'manifest-widget.json');

let latest = 0; // sequence number of the newest plan request
let shown = null; // the plan on screen
let landed = null; // the widget link whose section has been opened
let checkedAt = null;
let stale = false; // the plan on screen couldn't be checked again
let shownRequestId = null; // x-request-id of the reply on screen, when the API exposes it
let changes = null; // what changed at the newest revision, kept while that revision is on screen

const local = store.get(historyKey) === true ? null : household();
const pupils = local ?? apiPupils;
const request = local ? { day: schoolClock(new Date()).date } : apiRequest;
const demo = !local && isReplayFamily;
const extraFor = ref => demo && !carriesAdvice(shown) ? sample[ref] : null;
const scope = local ? 'daily:' + request.day : `${API_BASE}:${school.id}:${request.day}`;
const seenKey = `ksh:seen:${scope}`; // the last plan shown, so a later visit can say what changed
const readKey = `ksh:read:${scope}`; // identities of individual opened updates
const lastKey = `ksh:last:${scope}`; // { plan, at }: the last good plan, shown flagged when offline (#58, #71)
const shownKey = `ksh:shown:${scope}`; // { [ref]: [change ids] } a child's page has shown (#75)
const marksKey = `ksh:marks:${scope}`; // { [ref]: { revision, items } } changes not yet opened (#75)
const changesKey = `ksh:changes:${scope}`; // the latest "what changed", so a reload keeps it
const shownMap = () => storedMap(shownKey);
// Hidden by default (#76): the widget page and alerts show names and answers only once the
// parent switches it on here, on a private screen.
const travelScope = local ? 'daily' : school.id;
const prepKeys = {
  ticks: 'ksh:ticks:' + scope, mine: 'ksh:mine:' + scope,
  way: 'ksh:way:' + travelScope, route: 'ksh:route:' + travelScope,
};
// The localhost, private-network (a phone on the same Wi-Fi) and standalone (file://) previews
// also allow a fixed time for a demo. The hosted page has a public address, so it never does.
const privateHost = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);
const isLocalHost = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) || privateHost || location.protocol === 'file:';
function nowForPhase() {
  const now = new Date();
  const asked = demo && isLocalHost && new URLSearchParams(location.search).get('now');
  return demo && (!carriesAdvice(shown) || asked) ? replayClock(request.day, now, asked) : now;
}
// The widget's rows, dated "Today · …" or "Tomorrow · …" only on that exact date (#59), and
// flagged with its age when it couldn't be checked again.
function widgetFor(plan, views, now, finals, advice) {
  const { addons } = loadPrefs();
  const widget = describeWidget(plan, views, shownMap(), {}, {}, storedMap(marksKey));
  const ticks = storedMap(prepKeys.ticks);
  const mine = storedMap(prepKeys.mine);
  const ways = storedMap(prepKeys.way);
  const roads = storedMap(prepKeys.route);
  for (const [i, kid] of widget.children.entries()) {
    const view = views[i];
    const pupil = pupils[i];
    const prep = describePrepare(view, extraFor(kid.ref), {
      day: plan.day, now, stale, ticks, mine: mine[kid.ref],
      trip: local ? null : tripOf(plan, finals, kid.ref), way: ways[kid.ref], route: roads[kid.ref],
    });
    kid.todo = addons.todo && !stale ? describeWidgetTodo(prep) : null;
    if (!local) {
      const final = finals[kid.ref];
      kid.final = final.tone === 'conflict' || addons.news ? final : null;
      if (addons.phase && !stale && final.tone !== 'conflict') kid.phase = describeDayPhase(view, extraFor(kid.ref), plan.day, now)?.text;
      if (demo && addons.status && !carriesAdvice(plan)) {
        const events = view.closed || ['check', 'online', 'holiday'].includes(view.tone) || final.tone === 'conflict' || view.facts.some(f => f.conflict) ? [] : sampleStatus;
        const report = describeDayStatus(view, plan, { now, events, stale });
        if (report.key !== 'scheduledEnd') kid.status = { ...report, time: report.at && clock12(schoolClock(new Date(report.at)).time) };
        if (report.next) {
          kid.phase = null;
          kid.todo = null;
        }
      }
    }
    const tomorrow = following(plan.day);
    kid.state = dayState({ view, day: plan.day, now, local, stale, addons, changes: kid.changes,
      times: local ? pupil : extraFor(kid.ref)?.times, trip: prep.trip, todo: describeWidgetTodo(prep),
      events: local ? store.get(logKey(kid.ref, plan.day)) : demo && !carriesAdvice(plan) ? sampleStatus : [],
      weather: advice && view.tone === 'go' && advice.items.find(item => item.id === 'cold')?.lines[0],
      conflict: finals[kid.ref]?.tone === 'conflict',
      next: local ? localView(pupil, tomorrow, now).stamp : 'Check school calendar',
    });
    const state = kid.state;
    kid.next = !local && !stale && !state.urgent && addons.status
      && (state.stamp === 'Tomorrow' || state.latest.dismissal?.key === 'ended');
    if (!local && !stale) {
      if (addons.status && kid.status?.key === 'unknown') {
        kid.status = state.phase === 'during' ? { key: 'unknown', label: 'Attendance pending · no confirmation' }
          : state.phase === 'after' ? { key: 'unknown', label: 'Dismissal unconfirmed' } : null;
      }
      if (kid.next || state.urgent || (addons.status && (state.phase || state.latest.transport))) {
        kid.stamp = state.stamp;
        if (state.stamp !== view.stamp) kid.line = view.stamp + ' · ' + view.reason;
        if (state.stamp === 'Tomorrow') {
          kid.line = '';
          kid.settled = false;
        }
        if (state.stamp === 'Attendance pending' || state.stamp === 'End unconfirmed') kid.settled = false;
      }
      if (state.phase === 'after' || state.latest.dismissal || state.latest.attendance || finals[kid.ref].tone === 'conflict') kid.todo = null;
      if (state.phase === 'after' && !state.latest.dismissal && kid.status?.key === 'inSchool') {
        kid.status = { key: 'unknown', label: 'Dismissal unconfirmed' };
      }
    }
    if (kid.next) kid.todo = null;
    if (stale) {
      kid.line = 'Last plan · ' + view.stamp;
      kid.stamp = 'Out of date';
      kid.settled = false;
    }
    if (local) {
      kid.stamp = kid.state.stamp;
      kid.line = kid.state.message || view.reason;
      if (!['before', null].includes(kid.state.phase) || kid.state.latest.dismissal || kid.state.stamp === 'Tomorrow') kid.todo = null;
    }
  }
  const rel = relativeDay(plan.day, new Date());
  widget.today = rel === copy.header.today;
  if (rel) widget.date = rel + ' · ' + widget.date;
  if (demo) widget.basis = 'Replay · ' + schoolClock(now).time + ' IST · ' + widget.basis;
  if (local) {
    const last = Math.max(...widget.children.map(k => k.state.history[0]?.time ?? 0));
    widget.basis = 'Parent entries only' + (last ? ' · ' + new Date(last).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + ' IST' : '');
  }
  else if (stale) widget.basis += ' · ' + fill(copy.header.stale, { time: clock(checkedAt), age: ageOf(checkedAt) });
  return widget;
}
// The final answer per child (#98): the plan's heads-ups, read the same way as the advice card.
const adviceKey = `ksh:advice:${scope}`;
// One source for every screen (#111 review): a plan that carries its own advice (contracts/v2) is
// read as it is, with nothing filled in; only the v1 replay, which has none, uses the samples.
const adviceFor = (plan, views, now) => (!demo || carriesAdvice(plan) ? adviceFromPlan(plan, views, { stale, now })
  : describeAdvice(sampleAdvice, views, { day: plan.day, now, stale, hidden: hiddenToday(store.get(adviceKey), now), feeds: sampleFeeds, sources: sampleSources, grades: gradesOf() }));
const gradesOf = () => Object.fromEntries(pupils.map(p => [p.ref, p.grade]));
const finalsFor = (plan, views, advice) => describeFinal(views, advice, { stale, planAdvice: Object.fromEntries(plan.children.map(c => [c.ref, c.advice])) });
// The trip (#66): the plan's own action, bus legs and advice, as the backend gives them (#100).
// A denial from either side wins: the plan's own, or an official order that disagrees (#98).
// The sample road advisory stands in only for the replay plan, which carries no advice at all.
const tripOf = (plan, finals, ref) => {
  const child = plan.children.find(c => c.ref === ref) ?? {};
  // A v2 plan always carries advice (contracts/v2); only the v1 replay has none.
  const advice = 'advice' in child ? child.advice ?? {} : demo && !carriesAdvice(plan) ? sampleTravel : {};
  return {
    action: child.action,
    journey: child.journey ?? [],
    advice: finals[ref]?.tone === 'conflict' ? { ...advice, status: 'CHECK_BOTH_SOURCES', showTravel: false } : advice,
  };
};
const schoolTime = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' });
// No-break space, so "3:00 pm" never splits across lines.
const clock = date => date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '\u00a0');

function setBusy(busy) {
  refresh.disabled = busy;
  refresh.classList.toggle('is-busy', busy);
  view.setAttribute('aria-busy', String(busy));
}

async function load() {
  if (local) {
    shown = { day: request.day, children: pupils.map(({ ref }) => ({ ref })), revision: 0 };
    setBusy(false);
    render();
    return;
  }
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
    if (!shown && store.get(lastKey)?.plan?.revision > plan.revision) showKept();
    if (shown && plan.revision < shown.revision) {
      // Keep the newer plan, but say so: this happens when the service is reset between demo takes.
      stale = true;
      render();
      renderBanner(fill(copy.ui.olderPlan, { older: plan.revision, shown: shown.revision }), { reload: true });
      return;
    }
    const fresh = stale || !shown || plan.revision !== shown.revision;
    if (!shown) resetCalendar();
    const diff = diffPlans(shown ?? store.get(seenKey), plan, pupils);
    if (diff) {
      changes = diff;
      store.set(changesKey, diff);
      store.set(marksKey, mergeMarks(storedMap(marksKey), diff));
    } else if (changes?.toRevision !== plan.revision) changes = keptChanges(plan);
    shown = plan;
    shownRequestId = requestId;
    checkedAt = new Date();
    stale = false;
    store.set(seenKey, { revision: plan.revision, children: plan.children });
    store.set(lastKey, { plan, at: checkedAt.toISOString() });
    document.querySelector('.banner')?.remove(); // a good check clears "couldn't check again"
    if (diff) alertDevice(diff);
    // The same revision again: only say when it was checked, so a reminder being typed or
    // a focused control is never rebuilt under the parent's hands.
    if (fresh) render({ fresh });
    else { renderMeta(describeHeader(plan), false); tick(); }
  } catch (error) {
    if (seq !== latest) return;
    if (shown) {
      stale = true;
      render();
      renderBanner(fill(copy.ui.refreshFailed, { time: clock(checkedAt) }));
      renderMeta(describeHeader(shown), false);
    } else if (!showKept()) renderError(error);
  } finally {
    if (seq === latest) setBusy(false);
  }
}

// A reload of the same revision, or the kept plan offline, keeps what changed; anything else starts clean.
const keptChanges = plan => {
  const kept = store.get(changesKey);
  return kept?.toRevision === plan.revision && Array.isArray(kept.children) ? kept : null;
};

// Opened offline: the last plan this device checked, flagged with its age. Never shown as fresh.
function showKept() {
  const kept = store.get(lastKey);
  const at = new Date(kept?.at ?? NaN);
  let plan;
  try { plan = validatePlan(kept?.plan, request, school.id); } catch { return false; }
  if (Number.isNaN(at.getTime())) return false;
  shown = plan;
  changes = keptChanges(plan);
  checkedAt = at;
  stale = true;
  render();
  const sameDay = at.toDateString() === new Date().toDateString();
  const when = sameDay ? `at ${clock(at)}` : `on ${at.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })} at ${clock(at)}`;
  renderBanner(fill(copy.ui.staleCopy, { when, age: ageOf(at) }));
  return true;
}

// #family (the default), #child-K, or #you.
function route() {
  let hash = '';
  try { hash = decodeURIComponent(location.hash.slice(1)); } catch { /* a malformed link opens the family page */ }
  if (hash === 'you' || hash === 'you/notifications') return { page: 'you', section: hash.split('/')[1] };
  // child-K, or child-K/prepare/2026-01-21 from the widget's list (#74): an opaque ref, a
  // section and a date, never a name. A child no longer set up opens the family page.
  const [target, section, day] = hash.split('/');
  const ref = target.startsWith('child-') ? target.slice(6) : null;
  if (!pupils.some(p => p.ref === ref)) return { page: 'family' };
  return ['prepare', 'route', 'update'].includes(section) ? { page: 'child', ref, section, day: /^\d{4}-\d{2}-\d{2}$/.test(day ?? '') ? day : null } : { page: 'child', ref };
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

// Recheck on the report boundary, even with an explanation open. A preview
// with a fixed demo time advances only when its clock is changed.
const dates = new WeakMap();
let boundaryTimer;
let renderedAdvice;
function watchAdvice(plan, now) {
  clearTimeout(boundaryTimer);
  if (stale || !carriesAdvice(plan)) return null;
  const items = plan.children.flatMap(c => Array.isArray(c.advice?.items) ? c.advice.items.filter(Boolean) : []);
  if (!(isLocalHost && demo && new URLSearchParams(location.search).get('now'))) {
    const times = items.flatMap(item => [item.fetchedAt, item.verifiedAt, item.refreshBy, item.expiresAt].map(Date.parse));
    const delay = Math.min(...times.filter(t => t > now)) - now;
    if (delay <= 15 * 60_000) boundaryTimer = setTimeout(tick, delay);
  }
  return JSON.stringify([plan.children.map(c => c.advice), items.map(item => freshness(item, now.getTime()))]);
}

function render({ fresh = false, focus = false, partial = false, logChanged = false } = {}) {
  const plan = shown;
  const at = route();
  // A plan refresh must not destroy a half-written letter or an open family editor.
  const keepDraft = !focus && at.page === 'child' && content.querySelector('.drafts');
  const keepEditor = !focus && at.page === 'you' && content.querySelector('.setup-form, .daily details[open]');
  const header = describeHeader(plan);
  const now = nowForPhase();
  const views = pupils.map(pupil => local ? localView(pupil, plan.day, now) : describeChild(plan.children.find(c => c.ref === pupil.ref), pupil));
  const familyAdvice = local ? null : adviceFor(plan, views, now);
  const signature = watchAdvice(plan, now);
  const updateChild = partial && at.page === 'child' && signature !== renderedAdvice;
  const expanded = updateChild ? [...content.querySelectorAll('details[open]')].map(el => el.classList[0]).filter(Boolean) : [];
  const inputs = new Map();
  if (updateChild) for (const input of content.querySelectorAll('.prepare input[type=text]')) {
    inputs.set(input.id, { value: input.value, focused: document.activeElement === input,
      start: input.selectionStart, end: input.selectionEnd });
  }
  if (updateChild) partial = false;
  renderedAdvice = signature;
  const finals = local ? {} : finalsFor(plan, views, familyAdvice);
  const widget = widgetFor(plan, views, now, finals, familyAdvice);
  // One decision context per child (context.js): the card's line, "How we decided", the widget
  // note and the family's heads-ups all read the same sources, so they can't disagree.
  const contexts = local ? [] : views.map((v, i) => describeContext({ view: v, state: widget.children[i].state,
    advice: familyAdvice, final: finals[v.ref], changes: changes?.children.find(c => c.ref === v.ref)?.items ?? [],
    asOf: plan.asOf, stale, demo }));
  if ($('context').open) {
    const active = contexts.find(c => c.ref === $('context').dataset.ref);
    if (active) openContext(active);
  }
  widget.children.forEach((kid, i) => { kid.note = local ? null : widgetNote(kid, views[i], contexts[i]); });
  // Share the same date lookup between siblings, including on a minute tick.
  if (!dates.has(plan)) dates.set(plan, new Map());
  const pending = dates.get(plan);
  const readDay = iso => {
    if (!pending.has(iso)) {
      const query = dateRequest(request, iso);
      const read = fetchJson('/plans/resolve', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(query),
      }).then(({ body }) => checkedDate(body, query, plan)).catch(error => {
        if (error.status === 422) return null;
        pending.delete(iso);
        throw error;
      });
      pending.set(iso, read);
    }
    return pending.get(iso);
  };
  const outlook = async iso => replayOutlook(views, pupils, await readDay(iso));
  const showNext = kid => {
    const slot = h('span', { class: 'kid-note next-prep', 'aria-live': 'polite' }, 'Checking the next date…');
    nextPreparation(plan, kid.ref, readDay).then(text => {
      if (slot.isConnected && !stale && shown.revision === plan.revision) slot.textContent = text;
    });
    return slot;
  };
  // Use the same decision words in both the selected-day and weekly agendas.
  const calendarViews = views.map((v, i) => {
    const state = widget.children[i].state;
    return { ...v, conflict: state.conflict, stamp: stale ? v.stamp : schoolAnswer(v, state),
      tone: state.conflict ? 'check' : v.tone };
  });
  const tasks = stale ? [] : describeTasks(views);
  // Area heads-ups join the same list: trip ones before the to-dos, news and orders at the end.
  const held = new Set(Object.entries(finals).filter(([, f]) => f?.tone === 'conflict').map(([ref]) => ref));
  const heads = stale || local ? [] : headsUps(familyAdvice, views, { demo, hueOf, held });
  const firstTodo = tasks.findIndex(task => task.kind === 'todo');
  tasks.splice(firstTodo < 0 ? tasks.length : firstTodo, 0, ...heads.filter(x => x.priority >= 50));
  tasks.push(...heads.filter(x => x.priority < 50));
  for (const kid of widget.children) {
    for (const action of kid.state.actions) {
      if (local && action.stamp === 'Attendance pending') {
        tasks.push({ ref: kid.ref, name: kid.name, hue: kid.hue, kind: 'todo',
          label: action.stamp ?? 'Before school', text: action.text });
      }
    }
  }
  const notes = actionCentre(describeNotifications(stale ? null : changes, tasks), widget);
  for (const note of notes.items.filter(n => n.priority >= 85).reverse()) {
    tasks.unshift({ ...note, hue: hueOf(pupils.findIndex(p => p.ref === note.ref)) });
  }
  const why = (name, fact) => whyButton(name, fact, plan.revision);
  renderService();
  if (!widgetOnly && !partial) renderPeople(at); // the widget page never holds names it doesn't show
  if (!widgetOnly) {
    renderBell(notes, formatDate(plan.day, 'short'));
    if (inbox.open) bell.onclick();
  }
  refresh.hidden = !!local;
  if (local) meta.textContent = 'Parent entries only · IST';
  else renderMeta(header, fresh);
  document.body.dataset.page = widgetOnly ? 'widget' : at.page;
  applySeason(plan.day); // decorative only (#62)
  if (widgetOnly) {
    content.replaceChildren(widgetDetail() ? renderWidget(widget, childHref, showNext) : renderGenericWidget(describeGenericWidget(widget, { stale: stale ? ageOf(checkedAt) : null, closed: views.some(v => v.closed) })));
  } else if (at.page === 'child') {
    const index = pupils.findIndex(p => p.ref === at.ref);
    const child = views[index];
    const kid = widget.children[index];
    const pupil = pupils[index];
    setTitle(child.name, (local ? pupil.school + ' · ' : '') + child.grade + ' · ' + header.day);
    const summary = local && renderSummary(child, kid, renderLog(pupil, plan.day, now, () => render({ partial: true, logChanged: true })));
    const prepare = () => renderPrepare(child, extraFor(child.ref), { day: plan.day, keys: prepKeys,
      site: local ? null : school.site, trip: local ? null : tripOf(plan, finals, child.ref), now, stale, state: kid.state, local: !!local });
    if (partial && !!kid.next !== !!content.querySelector('.next-prep')) partial = false;
    if (partial) {
      if (!local) {
        const reports = content.querySelector('.report-slot');
        const latest = renderReports(kid);
        if (reports && reports.textContent !== (latest?.textContent ?? '')) {
          const open = reports.querySelector('details[open]');
          if (open && latest?.querySelector('details')) latest.querySelector('details').open = true;
          reports.replaceChildren(...[latest].filter(Boolean));
        }
      }
      const previous = $('day-summary');
      if (previous && summary && previous.textContent !== summary.textContent) previous.replaceWith(summary);
      const history = content.querySelector('.travel-history');
      const updates = travelHistory(kid.state);
      if (history && history.textContent !== updates.textContent) history.replaceWith(updates);
      if (local) {
        const prep = content.querySelector('.prepare');
        if (prep && prep.dataset.tone !== child.tone) {
          const next = prepare();
          for (const section of ['.travel-panel', '.checklist']) {
            if (prep.querySelector(section)?.open) next.querySelector(section).open = true;
          }
          prep.replaceWith(next);
        }
        if (logChanged || summary.textContent !== previous?.textContent) {
          content.querySelector('.calendar')?.replaceWith(upcoming([pupil], plan.day, now));
        }
      }
      return;
    }
    const updated = new Set(changes?.children.find(c => c.ref === child.ref)?.items.map(item => item.key));
    const ctx = contexts[index];
    const stack = h('div', { class: 'plan-stack' },
      local ? summary : renderChild(child, kid, plan.revision, index, fresh, updated),
      kid.next && h('section', { class: 'panel' }, h('h3', {}, 'Next date'), showNext(kid)),
      ctx && h('details', { class: 'fold context-fold' },
        h('summary', {}, copy.context.open, h('span', { class: 'ctx-brief-sum' }, ctx.line.join(' · '))),
        renderContext(ctx)),
      finals[child.ref]?.tone === 'conflict' && renderFinal(finals[child.ref]),
      at.day && at.day !== plan.day && h('p', { class: 'stale-link', role: 'status' }, fill(copy.widget.staleLink, { link: formatDate(at.day, 'short'), day: formatDate(plan.day, 'short') })),
      prepare(),
      demo && finals[child.ref]?.tone !== 'conflict' && renderFinal(finals[child.ref]),
      keepDraft && keepDraft.querySelector('details[open]') ? keepDraft : renderDrafts(pupils[index], plan.day, { child: plan.children.find(c => c.ref === child.ref), asOf: plan.asOf, advice: demo && !carriesAdvice(plan) ? sampleAdvice : [] }), // the letter's reasons from the same source as the answer
      !local && renderAreaMap(school.name), // the replay school's area (#63)
    );
    content.replaceChildren(stack, local ? upcoming([pupil], plan.day, now)
      : renderCalendar(plan, calendarViews, child.ref, why, { outlook, stale }));
    if (updateChild) {
      for (const name of expanded) content.querySelectorAll('details.' + name).forEach(el => { el.open = true; });
      content.querySelectorAll('.prepare input[type=text]').forEach(input => {
        const saved = inputs.get(input.id);
        if (!saved) return;
        input.value = saved.value;
        if (saved.focused) {
          input.focus({ preventScroll: true });
          input.setSelectionRange(saved.start, saved.end);
        }
      });
    }
    if (!local) markShown(child);
  } else if (at.page === 'you') {
    if (keepEditor) return;
    setTitle(copy.profile.heading, local ? 'Private to this browser' : isReplayFamily ? copy.profile.intro : copy.profile.introOwn);
    const profile = describeProfile(pupils, school, request.day);
    if (local) {
      profile.school = 'Daily plan · parent entries';
      profile.children.forEach((c, i) => { c.rows = [{ label: pupils[i].school, value: pupils[i].start + '–' + pupils[i].end + ' IST' }]; });
    }
    content.replaceChildren(renderProfile(profile, { local, reschedule: schedule }));
  } else {
    const rel = relativeDay(plan.day, new Date());
    setTitle(rel ? `${rel} · ${header.day}` : header.day, local ? 'Your daily plan' : school.name);
    const home = () => renderHome(widget, views, pupils, childHref, demo, contexts, openContext);
    const reminders = () => fold('Changes & reminders (' + tasks.length + ')',
      tasks.length && !stale && renderTasks(tasks, formatDate(plan.day, 'short'), childHref, why),
      'reminders', tasks.some(t => t.priority >= 85));
    if (partial) {
      const previous = content.querySelector('.home');
      const current = home();
      if (previous && previous.textContent !== current.textContent) {
        const active = previous.contains(document.activeElement) && document.activeElement.getAttribute('href');
        previous.replaceWith(current);
        if (active) Array.from(current.querySelectorAll('a')).find(a => a.getAttribute('href') === active)?.focus({ preventScroll: true });
      }
      const list = content.querySelector('.reminders');
      const latest = reminders();
      if (list && latest && list.textContent !== latest.textContent) {
        latest.open ||= list.open;
        list.replaceWith(latest);
      } else if (!latest) list?.remove();
      else if (!list) content.querySelector('.stream-stack')?.prepend(latest);
      return;
    }
    // Area heads-ups now sit in Changes & reminders and in each child's "How we decided".
    const evening = widget.children.some(k => k.state.stamp === 'Tomorrow');
    // Plan, then the stream, then the calendar: one column on a phone, two on a laptop, three wide.
    const stack = h('div', { class: 'plan-stack' }, home());
    const stream = h('div', { class: 'stream-stack' }, reminders(),
      demo && renderForward({ plan, pupils, schoolId: school.id, stale, index: sampleNoticeIndex, site: school.site }),
      demo && !carriesAdvice(plan) && renderSources(sampleSources)); // where heads-ups come from (#68)
    content.replaceChildren(stack, stream, local ? upcoming(pupils, plan.day, now, evening)
      : renderCalendar(plan, calendarViews, null, why, { outlook, stale, evening }));
  }
  // Deep links only open sections that are available for the selected child.
  if (!at.section) landed = null;
  if (!widgetOnly && at.section && landed !== location.hash) {
    landed = location.hash;
    const target = content.querySelector({ prepare: '.checklist', route: '.travel-panel', update: '.day-summary .daily', notifications: '.notification-settings' }[at.section]);
    if (target) {
      target.open = true;
      target.querySelector('summary').focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
    } else title.focus();
  } else if (!widgetOnly && focus) {
    title.focus({ preventScroll: true });
    document.querySelector('.top').scrollIntoView({ block: 'start' });
  }
}

// The widget's change mark clears once this child's page has been on screen at this revision.
// Another child's page, or an older revision, leaves it (#75).
// This child's changes are on screen: clear its mark, and remember which flagged changes
// were shown so a later revision carrying the same change doesn't mark it again (#75).
// Another child's mark, and a change that arrives later, stay.
function markShown(child) {
  if (document.hidden) return;
  const marks = storedMap(marksKey);
  if (marks[child.ref]) store.set(marksKey, Object.fromEntries(Object.entries(marks).filter(([ref]) => ref !== child.ref)));
  const ids = child.facts.filter(fact => fact.changed).map(fact => changeId(child.ref, fact));
  const seen = shownMap();
  const had = Array.isArray(seen[child.ref]) ? seen[child.ref] : [];
  if (ids.some(id => !had.includes(id))) store.set(shownKey, { ...seen, [child.ref]: [...new Set([...had, ...ids])] });
}

// Level 3 for the family page: one child's sources, in a sheet over the page.
function openContext(ctx) {
  const sheet = $('context');
  sheet.dataset.ref = ctx.ref;
  $('context-title').textContent = fill(copy.context.sheetTitle, { name: ctx.name });
  $('context-body').replaceChildren(renderContext(ctx));
  if (!sheet.open) sheet.showModal();
}

function renderMeta(header, fresh) {
  if (stale) {
    meta.replaceChildren(h('span', {}, header.basis),
      h('span', { class: 'checked is-stale' }, fill(copy.header.stale, { time: clock(checkedAt), age: ageOf(checkedAt) })));
    return;
  }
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

// Every surface names the day it is about (#59).
// The bell counts what is new for this plan until it is opened.
function renderBell(notes, date) {
  const read = store.get(readKey);
  const unread = notes.items.filter(n => !Array.isArray(read) || !read.includes(n.id)).length;
  bell.hidden = widgetOnly;
  bellCount.hidden = unread === 0;
  bellCount.textContent = String(unread);
  bell.setAttribute('aria-label', unread ? fill(copy.bell.unread, { count: unread }) : copy.bell.label);
  bell.onclick = () => {
    store.set(readKey, notes.items.map(n => n.id));
    renderBell(notes, date);
    $('inbox-title').replaceChildren(...dated(copy.bell.heading, date));
    $('inbox-body').replaceChildren(...[
      stale && h('p', { class: 'muted' }, 'Plan out of date. Check again for changes.'),
      notes.summary && h('p', { class: 'muted' }, notes.summary),
      notes.items.length === 0
        ? h('p', {}, copy.bell.none)
        : h('ul', { class: 'inbox' }, notes.items.map(note => h('li', { class: 'note-item' },
          h('div', { class: 'task-head' },
            h('span', { class: `chip${note.kind === 'alert' ? ' is-alert' : ''}` }, note.kind === 'alert' ? copy.bell.alert : note.at ? 'Report' : copy.bell.change),
            h('a', { href: `#child-${note.ref}`, class: 'task-who', onclick: () => inbox.close() }, `${note.name} · ${note.label}`)),
          h('p', {}, note.text),
          note.was && h('p', { class: `muted${note.added ? ' is-new' : ''}` }, note.was),
        ))),
      h('a', { href: '#you/notifications', class: 'link-small', onclick: () => inbox.close() }, copy.alerts.heading),
    ].filter(Boolean));
    if (!inbox.open) inbox.showModal();
  };
}

// The closing sentence a parent must not miss gets its own line. The words are unchanged.
function valueText(fact) {
  if (!fact.stress) return fact.text;
  const lead = fact.text.slice(0, -fact.stress.length).trimEnd();
  return h('span', {}, lead, ' ', h('strong', { class: 'stress' }, fact.stress));
}

// One child's page: the answer, then every line with its Why?.
function renderChild(child, kid, revision, index, fresh, updated = new Set()) {
  const tag = key => updated.has(key) && h('span', { class: 'updated' }, copy.changes.updated);
  return h('article', { id: `card-${child.ref}`, class: `card hue-${hueOf(index)}${fresh ? ' fresh' : ''}`, 'aria-labelledby': 'view-title' },
    h('span', { class: 'card-badge', 'aria-hidden': 'true' }, icon(child.tone, 20)),
    h('p', { class: 'stamp-row' }, h('span', { class: `stamp big${isSettled(child) ? '' : ' is-open'}` }, schoolAnswer(child, kid.state)), tag('action')),
    stale && h('p', { class: 'stale-card' }, fill(copy.ui.staleCard, { age: ageOf(checkedAt) })),
    h('p', { class: 'reason' }, child.reason),
    child.next && h('p', { class: 'next' }, child.next),
    child.facts.filter(f => f.changed && !f.conflict).map(f =>
      h('p', { class: 'notice-change' }, h('strong', {}, f.label + ' changed · '), f.text,
        f.caution && h('span', { class: 'note' }, f.caution))),
    h('div', { class: 'report-slot' }, renderReports(kid)),
    h('details', { class: 'school-facts', open: child.facts.some(f => f.conflict) },
      h('summary', {}, 'School notices and reasons'),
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
    ))))));
}

// While alerts are on and the page is open, check again every ten minutes.
let poll = null;
function schedule() {
  clearInterval(poll);
  poll = local ? null : setInterval(() => {
    if (alertsOn() || (!document.hidden && !editing())) load();
  }, 10 * 60_000);
}
// Only when the page is in the background: on screen, the bell already shows it.
// The parent's alert choices and quiet hours decide (#98); a change to the school's answer
// for the day is never held by quiet hours.
function alertDevice(diff) {
  const note = deviceAlert(diff, shown?.day, widgetDetail()); // no names when the parent hid them (#76)
  const conflict = shown.children.some(c => c.advice?.status === 'CHECK_BOTH_SOURCES' || c.restriction?.value === 'CAMPUS_CLOSED');
  const kind = conflict ? 'conflict' : diff.children.some(c => c.items.some(item => item.key === 'action')) ? 'answer' : 'plan';
  if (!note || !alertsOn() || document.visibilityState === 'visible' || !mayAlert(kind, loadPrefs(), schoolTime())) return;
  const key = 'ksh:alerted:' + scope;
  if (store.get(key) === shown.revision) return;
  const options = { body: note.body, tag: 'ksh-plan' };
  try {
    const notification = new Notification(note.title, options);
    notification.onclick = () => { window.focus(); if (!widgetOnly) bell.click(); };
    store.set(key, shown.revision);
  } catch {
    const revision = shown.revision;
    navigator.serviceWorker?.getRegistration().then(async registration => {
      if (!registration) return;
      await registration.showNotification(note.title, options);
      store.set(key, revision);
    })
      .catch(() => {}); // The bell remains available if device delivery is blocked.
  }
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
  ), renderUnknownWidget(pupils, request.day, widgetOnly && !widgetDetail()));
  if (!widgetOnly) content.append(renderHousehold(null));
}

// Footer line: which API answered and, for the demo's AWS shot, the request ID of the plan on screen.
function renderService() {
  if (local || widgetOnly) return;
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
window.addEventListener('storage', event => {
  if ([householdKey, historyKey, FAMILY_KEY, null].includes(event.key)) { location.reload(); return; }
  if (!shown) return;
  if (event.key === lastKey && !local && store.get(lastKey)?.plan?.revision > shown.revision) { load(); return; }
  if (event.key.startsWith('ksh:day:') || [shownKey, marksKey, prepKeys.ticks, prepKeys.mine, prepKeys.route, prepKeys.way, detailKey, readKey, 'ksh:prefs'].includes(event.key)) {
    if (widgetOnly || route().page === 'family') render();
    else if (route().page === 'child' && (!editing() || inbox.open)) render({ partial: true, logChanged: event.key.startsWith('ksh:day:') });
  }
});
document.addEventListener('visibilitychange', () => {
  const at = route();
  if (!local && !document.hidden && shown && !widgetOnly && at.page === 'child') {
    const pupil = pupils.find(p => p.ref === at.ref);
    markShown(describeChild(shown.children.find(c => c.ref === at.ref), pupil), shown.revision);
  }
});
refresh.addEventListener('click', load);
// "Skip to the plan" moves focus; changing the address would leave a child's page.
document.querySelector('.skip')?.addEventListener('click', event => { event.preventDefault(); title.focus(); });
$('day').textContent = formatDate(request.day);
if (local) {
  document.querySelector('.tape').textContent = 'Daily plan · on this device';
  document.querySelector('.colophon').hidden = true;
} else if (!isReplayFamily) document.querySelector('.tape').textContent = copy.setup.tape;
$('school').textContent = local ? 'Daily plan' : school.name;
renderService();
schedule();
load();
function editing() {
  return document.activeElement?.closest('form, input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]');
}
function tick() {
  if (!shown || document.hidden) return;
  if (local && schoolClock(new Date()).date !== request.day) { location.reload(); return; }
  if (!local && !stale && Date.now() - checkedAt.getTime() > 15 * 60_000) {
    stale = true;
    render();
    if (!refresh.disabled) load();
    return;
  }
  if (widgetOnly || ((!editing() || carriesAdvice(shown)) && route().page !== 'you')) render({ partial: true });
}
setInterval(tick, 60_000);
document.addEventListener('visibilitychange', tick);
window.addEventListener('offline', () => {
  if (!local && shown) {
    stale = true;
    render();
    renderBanner(fill(copy.ui.refreshFailed, { time: clock(checkedAt) }));
  }
});
window.addEventListener('online', () => { if (!local && (stale || !shown)) load(); });

if ('serviceWorker' in navigator && window.isSecureContext && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./worker.js').catch(() => {
    if (!widgetOnly) $('service').append(' Offline page unavailable.');
  });
}
