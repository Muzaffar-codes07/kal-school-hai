// Pure, per-child sample status logic (#99). The caller supplies trusted events, never news.
// at must include its date and timezone. source is a nonempty display string. Status events
// are observations at that time, not tracking or evidence of a child's current whereabouts.
import { status as words } from './copy-status.js';
import { schoolClock, clock12 } from './prepare.js';

// Only the fictional replay uses the plan date with the current school-local
// time. Real profiles keep the real date. A preview override must match the replay.
export function replayClock(day, now, override) {
  const fallback = schoolClock(now).time;
  const time = typeof override === 'string' && override.startsWith(day + 'T')
    && clock12(override.slice(11)) ? override.slice(11) : fallback;
  return new Date(day + 'T' + time + ':00+05:30');
}

const KINDS = {
  attendance: ['onTheWay', 'inSchool'], absent: ['absent'],
  bus: ['busDelayed'], dismissal: ['sentHomeEarly', 'schoolOver'],
};
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
const sourceText = value => typeof value === 'string' && value.trim() ? value.trim() : null;
const unknown = label => ({ key: 'unknown', label, at: null, source: null, next: false });

export function describeDayStatus(child, plan, { now, events = [], stale = false } = {}) {
  if (stale) return unknown(words.stale);
  if (!(now instanceof Date) || !Number.isFinite(now.getTime()) || !child?.ref || !plan?.day) return unknown(words.unknown);
  const clock = schoolClock(now);
  if (clock.date !== plan.day) return unknown(words.unknown);
  const candidates = [];
  for (const event of Array.isArray(events) ? events : []) {
    if (event?.ref !== child.ref || !sourceText(event.source) || !ISO.test(event.at ?? '')) continue;
    const at = new Date(event.at);
    if (!Number.isFinite(at.getTime()) || at > now || schoolClock(at).date !== plan.day) continue;
    const choices = KINDS[event.kind];
    const key = event.status ?? (choices?.length === 1 ? choices[0] : null);
    if (!choices?.includes(key)) continue;
    if (key === 'busDelayed' && !(Number.isInteger(event.delay) && event.delay > 0)) continue;
    candidates.push({ event, key, time: at.getTime() });
  }
  candidates.sort((a, b) => b.time - a.time);
  if (candidates.length) {
    const latest = candidates[0];
    const peers = candidates.filter(c => c.time === latest.time);
    if (peers.some(c => c.key !== latest.key || (c.key === 'busDelayed' && c.event.delay !== latest.event.delay))) return unknown(words.conflicting);
    return {
      key: latest.key,
      label: words[latest.key].replace('{delay}', String(latest.event.delay)),
      at: latest.event.at,
      source: [...new Set(peers.map(c => sourceText(c.event.source)))].join(' · '),
      next: latest.key === 'schoolOver' || latest.key === 'sentHomeEarly',
    };
  }
  // Only a sourced scheduled end can produce the weaker schedule message. No start/end
  // arithmetic ever produces inSchool, absent or confirmed dismissal.
  const entry = plan.children?.find(c => c.ref === child.ref) ?? child;
  const times = entry.times;
  const closed = entry.restriction?.state === 'KNOWN' && entry.restriction.value === 'CAMPUS_CLOSED';
  const conflict = Object.values(entry).some(f => f?.state === 'CONFLICT');
  if (!closed && !conflict && clock12(times?.end) && sourceText(times?.source) && clock.time >= times.end) {
    return { key: 'scheduledEnd', label: words.scheduledEnd.replace('{time}', clock12(times.end)), at: `${plan.day}T${times.end}:00+05:30`, source: times.source.trim(), next: false };
  }
  return unknown(words.unknown);
}
