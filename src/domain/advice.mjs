import { compareOrders, currentOrders, scopeOrder } from './orders.mjs';
import { activeClauses, resolve, scope } from './resolve.mjs';

// Only cited, applicable lessons can replace a pending routine or invalidate
// earlier hours. A simultaneous online timetable can still have START/END.
function outdated(c, lessons, winners) {
  if (lessons.state !== 'KNOWN') return false;
  const pending = c.topic === 'event' && c.value === 'ROUTINE_PENDING';
  const remote = c.topic === 'hours' && ['ONLINE', 'HOLIDAY'].includes(lessons.value);
  if (!pending && !remote) return false;
  return winners.some(l => l.issuer === c.issuer && l.series === c.series
    && l.issued !== null && c.issued !== null && l.issued > c.issued);
}

function instructions(head, active, grade, lessons) {
  const winners = active.filter(c => lessons.evidence.includes(c.id));
  const groups = new Map();
  for (const c of active) {
    if (!['preparation', 'journey', 'hours', 'event'].includes(c.topic) || !c.grades.includes(grade)
      || outdated(c, lessons, winners)) continue;
    const key = scope(c);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  const result = { preparation: [], journey: [], hours: [] };
  for (const key of [...groups.keys()].sort()) {
    const group = groups.get(key);
    const { topic, activity, item, direction, slot } = group[0];
    const fact = resolve(group, topic, grade);
    const winner = group.find(c => c.id === fact.evidence[0]);
    if (topic === 'event') {
      if (fact.state === 'KNOWN' && fact.evidence.every(id => head.evidence[id]?.clauseId === id)) {
        const needsCheck = fact.value !== 'ROUTINE_PENDING'
          && (lessons.value === 'HOLIDAY' || lessons.state === 'CONFLICT');
        const event = needsCheck
          ? { ...fact, state: 'CHECK_SCHOOL', evidence: [...fact.evidence, ...lessons.evidence].sort() }
          : { ...fact, day: winner.from };
        (result.events ??= []).push({ ...event, audience: winner.audience });
      }
      continue;
    }
    const target = topic === 'preparation' ? { activity, item } : topic === 'hours' ? { slot } : { direction };
    if (topic === 'hours' && winner.audience) target.audience = winner.audience;
    if (fact.evidence.some(id => head.evidence[id]?.clauseId !== id)) {
      result[topic].push({ ...target, state: 'UNKNOWN', value: null, evidence: [] });
      continue;
    }
    if (fact.state === 'KNOWN') {
      if (topic === 'preparation') {
        if (winner.obligation === 'WITHDRAWN') continue;
        Object.assign(target, { obligation: winner.obligation, audience: winner.audience });
      }
      if (topic === 'hours' && winner.force) target.force = winner.force;
      if (topic === 'journey') target.service = winner.service;
    }
    result[topic].push({ ...target, ...fact });
  }
  return result;
}

function schoolAction(child, pupil) {
  const mode = child.lessons.value;
  if (child.restriction.state === 'CONFLICT' || child.restriction.value === 'CAMPUS_CLOSED') return child;
  if (mode === 'HOLIDAY') {
    if (['GO_FOR_TEST', 'CHECK_TIMETABLE'].includes(child.action) || child.exam.state === 'CONFLICT') {
      return { ...child, action: 'CHECK_SCHOOL', reason: 'CONFLICTING_INSTRUCTIONS' };
    }
    return { ...child, action: 'NO_CLASS', reason: 'SCHOOL_HOLIDAY' };
  }
  if (mode === 'ONLINE' && pupil.lessonScheduled === 'YES' && child.reason === 'NO_CONFIRMED_PLAN') {
    return { ...child, action: 'ONLINE', reason: 'REMOTE_LESSONS' };
  }
  return child;
}

// Feed timestamps use complete UTC instants. A target date is never inferred
// from the hour on a clock. Re-fetches cannot extend an advisory's expiry.
function instant(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(s)) return NaN;
  const t = Date.parse(s);
  return Number.isFinite(t) && new Date(t).toISOString().replace('.000Z', 'Z') === s ? t : NaN;
}

function matchesFeed(feed, policy, day) {
  return feed?.schoolId === policy.schoolId && feed.policyVersion === policy.version
    && feed.day === day && feed.area === policy.area && Array.isArray(feed.records);
}

function fresh(provider, record, now) {
  const fetched = instant(record.fetchedAt);
  return instant(record.issuedAt) <= fetched && fetched <= now && now < instant(record.expiresAt)
    && now - fetched < provider.maxAgeSeconds * 1000;
}

// A successful empty read is distinct from failure to verify the relevant feed.
export function ordersUnavailable(policy, feed, body, now) {
  const providers = policy.providers.filter(p => p.kind === 'AUTHORITY');
  if (!providers.length) return false;
  if (!matchesFeed(feed, policy, body.day)) return true;
  return feed.records.some(record => {
    const provider = providers.find(p => p.issuer === record?.issuer);
    if (!provider || record.status !== 'ACTIVE') return false;
    if (record.day !== body.day || !Array.isArray(record.grades)) return true;
    const included = body.children.some(c => record.grades.includes(c.grade)
      && !(Array.isArray(record.excludedGrades) && record.excludedGrades.includes(c.grade)));
    return included && !fresh(provider, record, now);
  });
}

function signal(provider, input, now, calendar, policy, grade) {
  const { issuer, kind, origin } = provider;
  const { fetchedAt, issuedAt, expiresAt, headline, url, direction } = input;
  const fetched = instant(fetchedAt);
  const current = input.status === 'ACTIVE' && fresh(provider, input, now);
  // Only a genuine prior replacement may block revival. It still has to pass
  // the same source, date, institution and grade checks as an active order.
  if (!current && !(kind === 'AUTHORITY' && Array.isArray(input.supersedes)
    && ['ACTIVE', 'WITHDRAWN', 'RETRACTED'].includes(input.status)
    && instant(issuedAt) <= fetched && fetched <= now && instant(issuedAt) < instant(expiresAt))) return null;
  if (!Number.isSafeInteger(provider.maxAgeSeconds)
    || typeof headline !== 'string' || !headline.trim() || headline.length > 240
    || !['NEWS', 'AUTHORITY', 'WEATHER', 'TRAFFIC'].includes(kind)
    || typeof url !== 'string' || !URL.canParse(url)) return null;
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.origin !== origin || u.username || u.password) return null;
  const refreshBy = new Date(Math.min(instant(expiresAt), fetched + provider.maxAgeSeconds * 1000)).toISOString();
  const item = { issuer, kind, issuedAt, fetchedAt, expiresAt, refreshBy, headline, url };

  if (kind === 'AUTHORITY') {
    const order = scopeOrder(policy, provider, input, grade);
    if (!order) return null;
    Object.assign(item, order);
    if (!current) return { retired: item };
  }
  // Only a public traffic advisory can describe a driving diversion. No home,
  // private route, or school-bus stop is needed for this comparison.
  if (kind === 'TRAFFIC') {
    const { verifiedAt, startsAt, road, reference } = input;
    if (!['TO_SCHOOL', 'FROM_SCHOOL'].includes(direction)
      || !(fetched <= instant(verifiedAt) && instant(verifiedAt) <= now)
      || !(instant(startsAt) < instant(expiresAt))
      || calendar.format(instant(startsAt)) > input.day
      || calendar.format(instant(expiresAt) - 1) < input.day
      || ![road, reference].every(v => typeof v === 'string' && v.trim() && v.length <= 120)) return null;
    Object.assign(item, { direction, road, reference, verifiedAt, startsAt });
  }
  return { current: item };
}

function areaAdvice(policy, feeds, child, grade, day, now, calendar) {
  const items = [], unavailable = [];
  let unresolved = false;
  for (const provider of policy.providers) {
    const feed = provider.kind === 'TRAFFIC' ? feeds.traffic
      : provider.kind === 'AUTHORITY' ? feeds.orders : feeds.general;
    const records = matchesFeed(feed, policy, day) ? feed.records : [];
    const scoped = records.filter(r => r?.issuer === provider.issuer && r.day === day);
    const accepted = [], retired = [];
    // One current version per story. A duplicate or retracted record
    // invalidates that story instead of reviving its previous version.
    const byId = new Map();
    for (const r of scoped) {
      const previous = byId.get(r.id);
      if (previous === undefined) byId.set(r.id, r);
      else if (JSON.stringify(previous) !== JSON.stringify(r)) byId.set(r.id, null);
    }
    for (const record of byId.values()) {
      if (typeof record?.id !== 'string' || !record.id) {
        unavailable.push(provider.issuer);
        continue;
      }
      if (!Array.isArray(record.grades) || !record.grades.includes(grade)) continue;
      if (provider.kind === 'AUTHORITY' && Array.isArray(record.excludedGrades) && record.excludedGrades.includes(grade)) continue;
      const item = signal(provider, record, now, calendar, policy, grade);
      if (item?.current) accepted.push(item.current);
      else {
        if (item?.retired) retired.push(item.retired);
        unavailable.push(provider.issuer);
      }
    }
    if (!accepted.length) unavailable.push(provider.issuer);
    if (provider.kind === 'AUTHORITY') {
      const selected = currentOrders(accepted, retired);
      unresolved ||= selected.unresolved;
      for (const item of selected.items) items.push(item);
    } else {
      for (const item of accepted) items.push(item);
    }
  }
  const comparison = compareOrders(items, child);
  const { conflict } = comparison;
  const showTravel = !unresolved && comparison.showTravel;
  const authorityAction = unresolved && !conflict ? 'CHECK_SCHOOL' : comparison.authorityAction;
  const visible = items.filter(it => it.kind !== 'TRAFFIC' || showTravel);
  visible.sort((a, b) => Number(b.kind === 'AUTHORITY') - Number(a.kind === 'AUTHORITY') || b.issuedAt.localeCompare(a.issuedAt));
  return {
    status: conflict ? 'CHECK_BOTH_SOURCES' : !visible.length ? 'UNKNOWN' : unavailable.length ? 'PARTIAL' : 'AVAILABLE',
    ...(authorityAction ? { authorityAction } : {}),
    showTravel, items: visible, unavailable: [...new Set(unavailable)],
  };
}

export function enrichPlan(result, head, body, policy, feed, now, calendar) {
  const active = activeClauses(head, result.day);
  const children = result.children.map((original, i) => {
    const pupil = body.children[i];
    const child = schoolAction(original, pupil);
    const extras = instructions(head, active, pupil.grade, child.lessons);
    const advice = areaAdvice(policy, feed, child, pupil.grade, result.day, now.getTime(), calendar);
    // Hybrid attendance and participation are decided privately on-device.
    if (!['GO_FOR_CLASS', 'GO_FOR_TEST', 'HYBRID'].includes(child.action)) {
      if (['CHECK_SCHOOL', 'CHECK_TIMETABLE'].includes(child.action)
        && !['NO_CLASS', 'ONLINE'].includes(advice.authorityAction)) {
        const conditional = extras.preparation.filter(it => it.audience === 'CAMPUS');
        if (conditional.length) extras.conditionalPreparation = conditional.map(it => ({ ...it, condition: 'IF_ATTENDING_CAMPUS' }));
      }
      extras.preparation = [];
      extras.journey = [];
    }
    return { ...child, ...extras, advice };
  });
  if (!active.length && !children.some(c => c.advice.authorityAction)) return null;
  return { ...result, children };
}
