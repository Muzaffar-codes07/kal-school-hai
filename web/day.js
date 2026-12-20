// Dated observations, never inferred from the absence of a message.
// The clock is IST throughout. The parent log and replay fixtures are separate inputs.
import { clock12, schoolClock } from './prepare.js';

export const reports = {
  open: ['operation', 'School open'], closed: ['operation', 'School closed'],
  delayed: ['operation', 'Delayed opening'], pending: ['operation', 'Decision pending'],
  present: ['attendance', 'Present'], absent: ['attendance', 'Absent'],
  unconfirmed: ['attendance', 'Attendance pending'],
  outbound: ['journey', 'On the way'], returning: ['journey', 'Returning home'], home: ['journey', 'Reached home'],
  early: ['dismissal', 'Early dismissal'], ended: ['dismissal', 'School ended'],
  bus: ['transport', 'Bus delayed'], cancelled: ['transport', 'Bus cancelled'], running: ['transport', 'Bus running'],
  pickup: ['pickup', 'Pickup required'], changed: ['pickup', 'Pickup changed'], collected: ['pickup', 'Picked up'],
  blocked: ['route', 'Road closed'], flood: ['route', 'Waterlogging'], rain: ['route', 'Heavy rain'],
  diversion: ['route', 'Route changed'], clear: ['route', 'Disruption resolved'],
  emergency: ['alert', 'Emergency'], resolved: ['alert', 'Alert resolved'],
};
const keys = { attendance: { inSchool: 'present', onTheWay: 'outbound' }, dismissal: { schoolOver: 'ended', sentHomeEarly: 'early' } };

export function observations(events, ref, day, now) {
  const unique = new Map();
  for (const e of Array.isArray(events) ? events : []) {
    if (e?.ref !== ref || typeof e.source !== 'string' || !e.source.trim()) continue;
    const key = e.status ? keys[e.kind]?.[e.status] : e.kind;
    if (!Object.hasOwn(reports, key) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(e.at)) continue;
    const time = Date.parse(e.at);
    if (!Number.isFinite(time) || time > now) continue;
    const recorded = schoolClock(new Date(time)).date;
    if ((e.forDay ?? recorded) !== day || (recorded !== day && (reports[key][0] !== 'operation'
      || schoolClock(new Date(time + 86400000)).date !== day))) continue;
    if (key === 'bus' && (!Number.isInteger(e.delay) || e.delay <= 0 || e.delay > 720)) continue;
    if (key === 'delayed' && !clock12(e.start)) continue;
    const [group, title] = reports[key];
    const label = title + (key === 'bus' ? ' · ' + e.delay + ' min' : key === 'delayed' ? ' · ' + clock12(e.start) : '');
    unique.set(JSON.stringify([time, label, e.source]), { group, key, label, time, start: e.start, source: e.source });
  }
  return [...unique.values()].sort((a, b) => b.time - a.time || a.label.localeCompare(b.label) || a.source.localeCompare(b.source));
}

export function latestReports(history) {
  const latest = {};
  for (const item of history) {
    const prior = latest[item.group];
    if (!prior) latest[item.group] = item;
    else if (prior.time === item.time && prior.label !== item.label) {
      latest[item.group] = { key: 'disputed', label: 'Reports disagree', time: item.time };
    }
  }
  return latest;
}

export function dayState({ view, day, now, events, times, stale, local, conflict, trip, todo, weather, changes = [], next, addons }) {
  const clock = schoolClock(now);
  const today = clock.date === day;
  const withholdSamples = !local && (view.closed || ['check', 'online', 'holiday'].includes(view.tone) || conflict || view.facts.some(f => f.conflict));
  const history = stale || !today || withholdSamples ? [] : observations(events, view.ref, day, now);
  const latest = latestReports(history);
  const { attendance, journey, transport, pickup, dismissal, route, alert } = latest;
  const operation = local ? latest.operation?.key ?? 'pending'
    : ['online', 'holiday'].includes(view.tone) ? view.tone : view.closed ? 'closed' : view.tone === 'check' ? 'pending' : view.tone === 'hybrid' ? 'hybrid' : 'campus';
  const start = operation === 'delayed' ? latest.operation.start : times?.start;
  const end = times?.end;
  const allowed = !stale && !conflict && !view.closed && !['online', 'holiday'].includes(view.tone) && !view.facts.some(f => f.conflict)
    && (local ? ['open', 'delayed'].includes(operation) : view.tone !== 'check');
  const scheduled = allowed && today && clock12(start) && clock12(end) && start < end;
  const phase = !scheduled ? null : clock.time < start ? 'before' : clock.time < end ? 'during' : 'after';
  const home = journey?.key === 'home';
  const ended = dismissal || phase === 'after' || home || journey?.key === 'returning' || pickup?.key === 'collected';
  const evening = today && clock.time >= '18:00';
  const seen = Math.max(dismissal?.time ?? 0, journey?.time ?? 0, pickup?.time ?? 0);
  const travelCutoff = Math.max(seen, attendance?.time ?? 0);
  const actions = [];
  function add(rank, text, stamp, section, event, option) {
    actions.push({ rank, text, stamp, section, event, option });
  }
  if (alert?.key === 'emergency') add(100, 'Contact the school now', alert.label, null, alert);
  if (conflict || view.facts.some(f => f.conflict)) add(99, 'Check both sources with school', 'Check school');
  if (Object.values(latest).some(e => e.key === 'disputed')) add(98, 'Reports disagree · contact school', 'Unconfirmed');
  if (['changed','pickup'].includes(pickup?.key) && (!home || pickup.time > journey.time)) add(97, 'Confirm the pickup point with school', pickup.label, null, pickup);
  if (operation === 'closed' && (!local || !evening || now - latest.operation.time < 3600000)) add(96, 'Check for revised instructions', local ? 'School closed' : 'Campus closed', null, latest.operation);
  if (attendance?.key === 'absent' && (!evening || now - attendance.time < 3600000)) add(95, 'Verify absence with school', 'Absent', null, attendance, 'status');
  if (dismissal?.key === 'early' && !home && pickup?.key !== 'collected' && journey?.key !== 'returning') add(94, 'Confirm pickup with school', dismissal.label, null, dismissal, 'status');
  if (!trip?.denied && !conflict && operation !== 'closed' && !home) {
    if (['bus', 'cancelled'].includes(transport?.key) && transport.time >= travelCutoff)
      add(93, 'Check with the transport desk', transport.label, null, transport, 'status');
    if (route && !['clear', 'disputed'].includes(route.key)) add(92, 'Check the route before leaving', route.label, 'prepare', route);
    for (const leg of trip?.legs ?? []) {
      if (leg.direction === 'TO_SCHOOL' && (ended || phase === 'during' || attendance?.key === 'present')) continue;
      for (const road of leg.roads) {
        if (road.onRoute === 'yes' || road.onRoute === 'maybe')
          add(road.onRoute === 'yes' ? 89 : 55, (road.sample ? 'Sample · ' : '') + leg.label + (road.onRoute === 'yes' ? ' · route alert' : ' · possible match'), null, 'prepare', null, 'news');
      }
    }
  }
  if (operation === 'delayed' && start && clock.time < start) add(91, 'Starts at ' + clock12(start), 'Delayed opening', null, latest.operation);
  for (const change of changes) add(70, change.label + ' updated · see details');
  if (trip?.denied && !conflict) add(85, 'Trip unavailable · ask school');
  if (attendance?.key === 'unconfirmed' && !ended) add(75, 'Check with the school', 'Attendance pending', null, attendance, 'status');
  if (journey?.time === seen && (journey.key !== 'outbound' || journey.time > (attendance?.time ?? 0)) && (!home || !evening) && !(journey.key === 'outbound' && ended)) add(78, 'Reported ' + clock12(schoolClock(new Date(seen)).time), journey.label, null, journey, 'status');
  else if (pickup?.key === 'collected' && pickup.time === seen && !evening) add(77, 'Arrival home unconfirmed', pickup.label, null, pickup);
  else if (dismissal && !home && !evening) add(76, 'Return unconfirmed', dismissal.label, null, dismissal, 'status');
  else if (phase === 'after' && !home && !evening) add(74, 'Scheduled end passed · check pickup', 'End unconfirmed', null, null, 'phase');
  else if (attendance?.key === 'present' && !ended) add(75, 'Reported ' + clock12(schoolClock(new Date(attendance.time)).time), 'Present', null, attendance, 'status');
  else if (phase === 'during' && !ended && !attendance) add(73, 'Scheduled hours · no confirmation', 'Attendance pending', null, null, 'phase');
  if (evening && next && journey?.key !== 'returning' && phase !== 'during') add(81, next, 'Tomorrow', null, null, 'phase');
  if (!ended && !evening && !attendance && !trip?.denied && operation !== 'closed') {
    if (weather && allowed) add(60, 'Sample · ' + weather, null, null, null, 'news');
    if (todo) add(50, todo.yours || 'Sample · ' + todo.school[0], null, 'prepare', null, 'todo');
    if (phase === 'before' && operation !== 'delayed') add(40, 'Starts at ' + clock12(start), null, null, null, 'phase');
  }
  if (stale) actions.splice(0, actions.length, { rank: 100, stamp: 'Out of date', text: 'Last plan · ' + view.stamp });
  actions.sort((a,b) => b.rank - a.rank);
  const visible = actions.filter(a => a.rank >= 85 || !a.option || addons?.[a.option] !== false);
  const primary = visible.find(a => a.stamp);
  const lead = visible[0];
  const sample = !local && !lead?.text.startsWith('Sample ·') && (primary?.event || ['phase','status'].includes(primary?.option) || lead?.option === 'phase');
  const attendanceState = attendance?.key ?? (phase === 'during' && !ended ? 'pending' : 'unknown');
  // stampReport: the stamp comes from a report. Outside the parent's own plan every report is a sample.
  return { history, latest, operation, attendanceState, conflict: !!conflict, phase, start, end, stale, recommendation: view.stamp, actions,
    stampReport: !!primary?.event, sampleReports: !local,
    stamp: primary?.stamp ?? view.stamp, message: lead && (sample ? 'Sample · ' : '') + lead.text,
    section: lead?.section, more: Math.max(0, visible.length - 1), urgent: lead?.rank >= 85 };
}

// Only the newest record in each channel belongs in the bell. Older ones stay in history.
export function actionCentre(notes, widget) {
  const items = new Map();
  function include(note) {
    const id = JSON.stringify([note.ref, note.label, note.text, note.at]);
    const previous = items.get(id);
    items.set(id, { ...previous, ...note, id, priority: Math.max(previous?.priority ?? 0, note.priority ?? 0) });
  }
  for (const item of notes.items) {
    const same = notes.items.find(n => n.kind === 'alert' && n.ref === item.ref && n.label === item.label);
    if (same && item.kind === 'change') include({ ...item, text: same.text, priority: 80 });
    else include({ ...item, priority: item.kind === 'alert' ? 80 : 10 });
  }
  for (const { ref, name, state } of widget.children) {
    const used = new Set();
    for (const a of state.actions) {
      if (a.rank < 85 || state.stale) continue;
      include({ ref, name, label: a.stamp ?? 'Travel', kind: 'alert', priority: a.rank,
        text: (a.event ? a.event.source + ' · ' : '') + a.text, at: a.event?.time });
      if (a.event) used.add(a.event);
    }
    for (const e of Object.values(state.latest)) {
      if (used.has(e) || !e.source) continue;
      if (['pickup','transport','route'].includes(e.group) && state.latest.journey?.key === 'home' && state.latest.journey.time >= e.time) continue;
      if (e.group === 'transport' && state.latest.attendance?.time > e.time) continue;
      include({ ref, name, label: e.label, text: e.source + ' · ' + clock12(schoolClock(new Date(e.time)).time), at: e.time, kind: 'change' });
    }
  }
  return { ...notes, items: [...items.values()].sort((a,b) => b.priority - a.priority || (b.at ?? 0) - (a.at ?? 0)) };
}
