// A device-side reference presenter. Give it only this child's choices for this
// school and day. Pass the plan that is currently on screen, never an old cache.
const labels = {
  REQUIRED: 'Required', REQUESTED: 'School request', OPTIONAL: 'Optional', PROVIDED: 'School-provided',
};
const campusActions = new Set(['GO_FOR_CLASS', 'GO_FOR_TEST']);

export function tonight(child, { participation = {}, attending = false, stale = false } = {}) {
  const result = { groups: [], confirm: [], disputed: [], status: 'UNKNOWN' };
  if (stale) return result;
  if (child.advice?.status === 'CHECK_BOTH_SOURCES') return { ...result, status: 'CHECK_ATTENDANCE' };
  if (child.action === 'HYBRID' && attending !== true) return { ...result, status: 'CHECK_ATTENDANCE' };
  if (!campusActions.has(child.action) && child.action !== 'HYBRID') {
    return { ...result, status: ['ONLINE', 'NO_CLASS'].includes(child.action) ? 'NO_CAMPUS' : 'UNKNOWN' };
  }
  const pending = new Map();
  const tasks = [];
  for (const it of child.preparation) {
    if (it.state !== 'KNOWN' || !Object.hasOwn(labels, it.obligation) || !it.evidence.length) {
      result.disputed.push({ activity: it.activity, evidence: it.evidence });
      continue;
    }
    const participantOnly = it.audience === 'PARTICIPANTS';
    if (participantOnly) {
      const selected = Object.hasOwn(participation, it.activity) ? participation[it.activity] : undefined;
      if (selected === false) continue;
      if (selected !== true) {
        const ids = pending.get(it.activity) ?? new Set();
        for (const id of it.evidence) ids.add(id);
        pending.set(it.activity, ids);
        continue;
      }
    }
    tasks.push({ ...it, participantOnly, checkable: it.obligation !== 'PROVIDED' });
  }
  result.confirm = [...pending].map(([activity, ids]) => ({ activity, evidence: [...ids] }));
  for (const [key, label] of Object.entries(labels)) {
    const items = tasks.filter(t => t.obligation === key);
    if (items.length) result.groups.push({ label, items });
  }
  result.status = result.disputed.length || result.confirm.length ? 'CHECK' : tasks.length ? 'READY' : 'UNKNOWN';
  return result;
}

export function nightBefore(child, options = {}) {
  const { direction, now = new Date() } = options;
  if (options.stale) return [{ label: 'Check for updates', text: 'Refresh the school plan first.', evidence: [] }];
  const section = tonight(child, options);
  const lines = [];
  const add = (label, text, evidence) => lines.push({ label, text, evidence });
  if (child.advice.status === 'CHECK_BOTH_SOURCES') {
    add('Check both sources', 'Contact the school before planning travel.', []);
    return lines;
  }
  const exception = child.advice.items.find(i => i.kind === 'AUTHORITY' && i.effects?.includes('BREAK_EXEMPT'));
  if (exception) lines.push({ label: 'Break exception', text: 'This break excludes your class. Check the timetable.',
    source: exception.url, issuer: exception.issuer, sourceType: exception.sourceType, orderId: exception.id });
  // A schedule change is informational even when the class timetable is missing.
  const bus = child.transport;
  const pending = ['CHECK_TIMETABLE', 'CHECK_SCHOOL'].includes(child.action)
    && child.reason !== 'CONFLICTING_INSTRUCTIONS' && !child.advice.authorityAction;
  if (bus?.state === 'KNOWN' && bus.value === 'FOLLOWS_NEW_HOURS' && bus.evidence.length
    && (pending || child.advice.showTravel)) {
    add('Bus schedule', 'Buses follow the revised school hours. Stop times are unknown.', bus.evidence);
  }
  for (const it of child.events ?? []) {
    if (!it.evidence.length || (it.value === 'HOSTEL_RETURN' && options.boarding === 'DAY')) continue;
    if (it.state === 'CHECK_SCHOOL') {
      add('Check with school', it.value === 'HOSTEL_RETURN'
        ? 'Confirm the hostel return date before travelling.' : 'Confirm the new session date.', it.evidence);
      continue;
    }
    if (it.state !== 'KNOWN') continue;
    if (it.value === 'HOSTEL_RETURN') {
      if (options.boarding === 'BOARDER') add('Hostel return', it.day, it.evidence);
      else add('Confirm boarding status', 'Does the hostel notice apply?', it.evidence);
    }
    if (it.value === 'ROUTINE_PENDING') add('Check with school', 'Next routine pending.', it.evidence);
    if (it.value === 'SESSION_START') add('New session', it.day, it.evidence);
  }
  for (const it of child.conditionalPreparation ?? []) {
    if (it.condition === 'IF_ATTENDING_CAMPUS' && it.state === 'KNOWN' && it.evidence.length) {
      add('If attending campus', labels[it.obligation] + ' • ' + it.value, it.evidence);
    }
  }
  for (const it of section.disputed) add('Check with school', it.activity, it.evidence);
  for (const it of section.confirm) add('Confirm participation', it.activity, it.evidence);
  for (const group of section.groups) {
    for (const it of group.items) add(group.label, it.activity + ' • ' + it.value, it.evidence);
  }
  const going = campusActions.has(child.action) || (child.action === 'HYBRID' && options.attending === true);
  if (!going || !child.advice.showTravel || !['TO_SCHOOL', 'FROM_SCHOOL'].includes(direction)) return lines;
  const trip = child.journey.find(j => j.direction === direction);
  if (trip) add(direction === 'TO_SCHOOL' ? 'To school' : 'Going home',
    trip.state === 'KNOWN' ? trip.value : 'Check with the transport desk.', trip.evidence);
  for (const item of child.advice.items) {
    if (item.kind !== 'TRAFFIC' || item.direction !== direction) continue;
    if (!(Date.parse(item.verifiedAt) <= now.getTime() && now.getTime() < Date.parse(item.refreshBy))) {
      add('Check for updates', 'Road advisory needs a fresh check.', []);
      continue;
    }
    lines.push({ label: 'Road advisory', text: item.headline, source: item.url, issuer: item.issuer,
      road: item.road, reference: item.reference, issuedAt: item.issuedAt, verifiedAt: item.verifiedAt,
      startsAt: item.startsAt, expiresAt: item.expiresAt, refreshBy: item.refreshBy });
  }
  return lines;
}
