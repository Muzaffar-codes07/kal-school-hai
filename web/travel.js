// Getting there, each way on its own (#66), in the shape of the v2 plan contract (#100):
//   child.journey: [{ direction, service, state, value, evidence }]   the school's own bus legs
//   child.advice:  { status, showTravel, items, unavailable }          area advisories (#68)
// A morning cancellation never touches the return. A road advisory shows only with its issuer
// and time, only while it is current, and an expired one is never shown. A source that couldn't
// be read is named, never read as "all clear". An official order that disagrees with the school
// hides the trip altogether, and so does a
// plan that withholds it. Nothing here leaves the device.
import * as copy from './copy.js';
import { fill, formatDate } from './view.js';
import { clock12, schoolClock } from './prepare.js';

export const DIRECTIONS = ['TO_SCHOOL', 'FROM_SCHOOL'];

// The roads on the family's way (#66), typed by the parent and kept on the device. Never sent:
// a route is matched here, against the road each advisory names.
export const MAX_ROADS = 8;
export function parseRoute(text) {
  if (typeof text !== 'string') return [];
  const roads = text.split(/[,;\n]+/).map(r => r.replace(/\s+/g, ' ').trim().slice(0, 60)).filter(Boolean);
  return [...new Set(roads)].slice(0, MAX_ROADS);
}
const norm = s => String(s).toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
// 'yes' only for the same road, named exactly, by an advisory that cites a reference or link.
// A whole-word part ("Ring Road" in "Outer Ring Road") or an uncited advisory is only 'maybe':
// a shared word such as "Marg" is no proof of the same road. Never a partial word.
function routeMatch(road, route, cited) {
  if (typeof road !== 'string' || !norm(road)) return 'no';
  const a = norm(road);
  if (route.some(r => norm(r) === a)) return cited ? 'yes' : 'maybe';
  const words = x => ` ${x} `;
  return route.some(r => norm(r) && (words(a).includes(words(norm(r))) || words(norm(r)).includes(words(a)))) ? 'maybe' : 'no';
}
const rank = r => ({ yes: 0, maybe: 1 })[r.onRoute] ?? 2;
const GOING = new Set(['GO_FOR_CLASS', 'GO_FOR_TEST', 'HYBRID']);
const ms = iso => (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(iso) ? Date.parse(iso) : NaN);
// The time in school time, with the date when it isn't the plan day.
const at = (iso, day) => {
  const c = schoolClock(new Date(iso));
  return c.date === day ? clock12(c.time) : `${clock12(c.time)}, ${formatDate(c.date, 'short')}`;
};

// The same response can outlive its refresh window while the parent is reading it.
// Use the supplied clock, including for a replay. A previous day never revives a report.
export function freshness(item, now) {
  const issued = ms(item.issuedAt), expires = ms(item.expiresAt);
  const refresh = ms(item.refreshBy);
  if (!Number.isFinite(now) || !(issued <= now && now < expires)) return 'invalid';
  const fetched = item.sample === true ? issued : ms(item.fetchedAt);
  if (!(issued <= fetched && fetched <= now && fetched < refresh)) return 'invalid';
  if (item.kind === 'TRAFFIC') {
    const verified = ms(item.verifiedAt);
    if (!(fetched <= verified && verified < expires)) return 'invalid';
    if (verified > now) return 'recheck';
  }
  return now < refresh ? 'current' : 'recheck';
}

function advisory(item, day, now, route) {
  const t = copy.travel;
  const issuer = t.sources[item.issuer] ?? copy.advice.issuers[item.issuer];
  const headline = typeof item.headline === 'string' ? item.headline.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  const status = freshness(item, now);
  if (!issuer || !headline || status === 'invalid') return null;
  if (status === 'recheck') return { recheck: fill(t.recheck, { issuer }) };
  const issued = ms(item.issuedAt);
  const reference = typeof item.reference === 'string' && item.reference.trim() ? item.reference.trim().slice(0, 40) : null;
  const time = at(item.issuedAt, day);
  const source = fill(reference ? t.source : t.sourceNoRef, { issuer, reference, time });
  const starts = ms(item.startsAt);
  const when = Number.isFinite(starts) && starts > issued
    ? fill(t.window, { from: at(item.startsAt, day), until: at(item.expiresAt, day) })
    : fill(t.until, { until: at(item.expiresAt, day) });
  const cited = reference !== null || (typeof item.url === 'string' && /^https:\/\//.test(item.url));
  return { headline, source, when, sample: item.sample === true, onRoute: route.length ? routeMatch(item.road, route, cited) : null };
}

// way: the parent's usual way, kept on the device. The school's bus legs show only for the bus.
export function describeTravel(child, { day, now, stale = false, way = null, route = [] } = {}) {
  const t = copy.travel;
  const empty = { note: null, legs: [], unavailable: null };
  if (!child || (child.action && !GOING.has(child.action))) return empty;
  if (stale) return { ...empty, note: t.stale };
  const advice = child.advice ?? {};
  // A denial from either source hides the whole trip. Only CHECK_BOTH_SOURCES is called a
  // disagreement; showTravel false on its own only says the trip isn't given.
  if (advice.status === 'CHECK_BOTH_SOURCES') return { ...empty, note: t.conflict, conflict: true, denied: true };
  if (advice.showTravel === false) return { ...empty, note: t.withheld, denied: true };
  const when = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const clock = schoolClock(when);
  const journey = Array.isArray(child.journey) ? child.journey : [];
  const items = advice.showTravel && ['PARTIAL', 'AVAILABLE'].includes(advice.status) && Array.isArray(advice.items) ? advice.items : [];
  const legs = DIRECTIONS.map(direction => {
    const leg = journey.find(j => j?.direction === direction);
    const bus = way !== 'bus' || journey.length === 0 ? null
      : leg?.state === 'KNOWN' && typeof leg.value === 'string' && leg.evidence?.length
        ? { value: leg.value, from: t.fromNotice, service: leg.service ?? null }
        : { value: t.legUnknown, from: null, service: null };
    const roads = items.filter(i => i?.kind === 'TRAFFIC' && i.direction === direction)
      .map(i => advisory(i, day ?? clock.date, when.getTime(), Array.isArray(route) ? route : [])).filter(Boolean)
      .sort((a, b) => rank(a) - rank(b)); // on your route first, then possibly
    return { direction, label: t.legs[direction], bus, roads };
  }).filter(leg => leg.bus || leg.roads.length);
  const names = [...new Set((Array.isArray(advice.unavailable) ? advice.unavailable : []).map(k => t.sources[k]).filter(Boolean))];
  return { note: null, legs, unavailable: names.length ? fill(t.unavailable, { names: names.join(' or ') }) : null };
}
