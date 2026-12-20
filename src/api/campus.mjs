// The registry is maintained by the school, outside the public API. It binds a
// document to its source blocks, never to a predetermined attendance answer.
import { isDeepStrictEqual } from 'node:util';
import { requireThat } from './errors.mjs';
import { day, exact, matches } from './validation.mjs';
import { authorityEffects } from '../domain/orders.mjs';
import { enrichPlan, ordersUnavailable } from '../domain/advice.mjs';

const token = v => matches(v, /^[a-zA-Z0-9_-]{1,32}$/);
const text = v => typeof v === 'string' && v.trim() !== '' && v.length <= 240 && !/[\x00-\x1f]/.test(v);
const unique = (xs, ok) => Array.isArray(xs) && xs.length > 0 && new Set(xs).size === xs.length && xs.every(ok);
const check = ok => requireThat(ok, 'INVALID_NOTICE');
const types = new Map([
  ['lessons', ['IN_PERSON', 'HYBRID', 'ONLINE', 'HOLIDAY']],
  ['exam', ['MOVED', 'DATE_PENDING', 'IN_PERSON']],
  ['restriction', ['CAMPUS_CLOSED', 'LIFTED']],
  ['transport', ['REGULAR', 'SUSPENDED', 'FOLLOWS_NEW_HOURS']],
  ['request', ['PREFER_CAMPUS']],
  ['onlineAttendance', ['CAMERA_EACH_LESSON']],
]);
const common = ['id', 'schoolId', 'issuer', 'series', 'issued', 'from', 'through',
  'grades', 'topic', 'value', 'page', 'anchor'];

function validateTopic(c, policy) {
  const fields = [...common];
  if (Object.hasOwn(c, 'weekdays')) {
    fields.push('weekdays');
    check(unique(c.weekdays, n => Number.isInteger(n) && n >= 1 && n <= 7));
  }
  if (c.topic === 'event') {
    fields.push('audience');
    // "To be announced" lasts until the school announces it; the other events have one day.
    check((c.from === c.through || c.value === 'ROUTINE_PENDING') && (c.value === 'HOSTEL_RETURN' ? c.audience === 'BOARDERS'
      : ['ROUTINE_PENDING', 'SESSION_START'].includes(c.value) && c.audience === 'CAMPUS'));
  } else if (c.topic === 'preparation') {
    fields.push('activity', 'item', 'audience', 'obligation');
    check(text(c.activity) && token(c.item) && text(c.value)
      && ['CAMPUS', 'PARTICIPANTS'].includes(c.audience)
      && ['REQUIRED', 'REQUESTED', 'OPTIONAL', 'PROVIDED', 'WITHDRAWN'].includes(c.obligation));
  } else if (c.topic === 'journey') {
    fields.push('direction', 'service');
    check(['TO_SCHOOL', 'FROM_SCHOOL'].includes(c.direction) && text(c.value)
      && ['CANCELLED', 'DETOUR', 'DELAY', 'REPLACEMENT', 'RESTORED'].includes(c.service));
  } else if (c.topic === 'hours') {
    fields.push('slot');
    if (Object.hasOwn(c, 'force') || Object.hasOwn(c, 'audience')) {
      fields.push('force', 'audience');
      check(['RULE', 'REQUEST', 'STATED'].includes(c.force)
        && ['CAMPUS', 'FAMILY_DROP_OFF', 'FAMILY_PICK_UP'].includes(c.audience));
    }
    check(['GATE', 'REPORT', 'START', 'END'].includes(c.slot)
      && matches(c.value, /^(?:[01]\d|2[0-3]):[0-5]\d$/));
  } else {
    check(types.has(c.topic) && (types.get(c.topic).includes(c.value) || c.value === 'HOLD'));
    if (c.topic === 'exam') {
      fields.push('examKind', 'originalDates');
      check(policy.examKinds.includes(c.examKind) && unique(c.originalDates, day));
      if (c.value === 'MOVED') {
        fields.push('newDate');
        check(day(c.newDate) && c.from <= c.newDate && c.newDate <= c.through);
      }
    }
  }
  check(exact(c, fields));
}

export function validateCampusNotice(notice, schoolId, policy) {
  check(exact(notice, ['schoolId', 'document', 'issued', 'sourceUrl', 'sourceDigest', 'policyVersion', 'clauses'])
    && notice.schoolId === schoolId && token(notice.document) && notice.policyVersion === policy.version
    && Array.isArray(notice.clauses) && notice.clauses.length > 0 && notice.clauses.length <= 50);
  const source = policy.documents.find(d => d.document === notice.document);
  check(source && notice.sourceUrl === source.url && text(source.url) && URL.canParse(source.url)
    && new URL(source.url).protocol === 'https:' && !new URL(source.url).username && !new URL(source.url).password
    && (day(notice.issued) || notice.issued === null) && notice.issued === source.issued && notice.sourceDigest === source.digest
    && matches(source.digest, /^[a-f0-9]{64}$/) && Array.isArray(source.blocks));
  // Only the trusted registry can supply this independent, human-reviewed set.
  // A matching PDF digest and topic alone say nothing about the actual claim.
  check(Array.isArray(source.facts) && source.facts.length === notice.clauses.length
    && source.facts.every(f => f && typeof f.id === 'string'));
  const period = source.academicPeriod;
  if (period !== undefined) {
    check(exact(period, ['from', 'through']) && day(period.from) && day(period.through)
      && period.from <= period.through && Date.parse(period.through) - Date.parse(period.from) <= 365 * 86400000);
  }
  const approved = new Map(source.facts.map(f => [f.id, f]));
  check(approved.size === source.facts.length);
  const evidence = Object.create(null);
  const used = new Set();
  for (const c of notice.clauses) {
    check(c && matches(c.id, /^[a-zA-Z0-9_-]{1,64}$/) && c.id.startsWith(notice.document + '-')
      && !Object.hasOwn(evidence, c.id) && c.schoolId === schoolId && c.issued === source.issued
      && c.issuer === schoolId && token(c.series) && c.series === source.series
      && unique(c.grades, g => policy.grades.includes(g))
      && day(c.from) && day(c.through) && c.from <= c.through
      && Date.parse(c.through) - Date.parse(c.from) <= 365 * 86400000
      && Number.isSafeInteger(c.page) && c.page > 0 && text(c.anchor));
    if (c.issued === null) check(c.from === c.through);
    if (c.weekdays !== undefined) check(period);
    if (period) check(period.from <= c.from && c.through <= period.through);
    validateTopic(c, policy);
    check(isDeepStrictEqual(c, approved.get(c.id)));
    const block = source.blocks.find(b => b.page === c.page && b.anchor === c.anchor);
    check(block && text(block.summary) && Array.isArray(block.topics) && block.topics.includes(c.topic));
    used.add(block);
    evidence[c.id] = {
      clauseId: c.id, document: source.document, url: source.url, issued: source.issued,
      page: block.page, anchor: block.anchor, summary: block.summary,
      sourceDigest: source.digest, policyVersion: policy.version,
    };
  }
  check(used.size === source.blocks.length);
  return evidence;
}

export function checkPolicy(policy) {
  requireThat(token(policy.schoolId) && token(policy.version)
    && unique(policy.grades, g => (Number.isSafeInteger(g) && g > 0) || token(g))
    && unique(policy.examKinds, token) && Array.isArray(policy.reviewers)
    && policy.reviewers.every(text) && Array.isArray(policy.documents) && policy.documents.every(d => d && token(d.document))
    && new Set(policy.documents.map(d => d.document)).size === policy.documents.length,
    'STORE_UNAVAILABLE');
  let calendar;
  try {
    if (text(policy.timeZone)) calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: policy.timeZone });
  } catch { /* Invalid school time zone. */ }
  requireThat(calendar && token(policy.area)
    && (policy.institutionType === undefined || token(policy.institutionType)) && Array.isArray(policy.providers)
    && policy.providers.every(p => p && token(p.issuer)
      && ['AUTHORITY', 'NEWS', 'WEATHER', 'TRAFFIC'].includes(p.kind)
      && text(p.origin) && URL.canParse(p.origin) && new URL(p.origin).origin === p.origin
      && p.origin.startsWith('https://')
      && (p.kind !== 'AUTHORITY' || unique(p.effects, v => authorityEffects.includes(v)))
      && Number.isSafeInteger(p.maxAgeSeconds) && p.maxAgeSeconds > 0)
    && new Set(policy.providers.map(p => p.issuer)).size === policy.providers.length, 'STORE_UNAVAILABLE');
  return calendar;
}

export function campusLoader({ readPolicy, readSignals, readOrders, readTraffic, clock = () => new Date() }) {
  return async schoolId => {
    const policy = structuredClone(await readPolicy(schoolId));
    if (!policy) return null;
    requireThat(policy.schoolId === schoolId, 'STORE_UNAVAILABLE');
    const calendar = checkPolicy(policy);
    return {
      policy, sources: policy, validate: validateCampusNotice,
      reviewers: new Set(policy.reviewers), keyPrefix: schoolId + ':',
      async enrich(result, head, body) {
        // A failed area feed cannot prevent reading the reviewed school plan.
        const load = async reader => {
          try { return await reader?.(schoolId, body.day); } catch { return null; }
        };
        const enabled = (...kinds) => policy.providers.some(p => kinds.includes(p.kind));
        const [general, orders, traffic] = await Promise.all([
          enabled('NEWS', 'WEATHER') ? load(readSignals) : null,
          enabled('AUTHORITY') ? load(readOrders) : null,
          enabled('TRAFFIC') ? load(readTraffic) : null,
        ]);
        const now = clock();
        const feeds = { general, orders, traffic };
        const enriched = enrichPlan(result, head, body, policy, feeds, now, calendar);
        if (!enriched && ordersUnavailable(policy, feeds, body, now.getTime(), calendar)) {
          throw Object.assign(new Error('UNSUPPORTED_DAY'), { code: 'UNSUPPORTED_DAY', orderCheck: 'UNAVAILABLE' });
        }
        return enriched;
      },
    };
  };
}
