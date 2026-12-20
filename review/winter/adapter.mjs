// Turns the reviewed register into v2 inputs and one answer into comparable lines.
// No school, date or class is written here: they all come from the CSV files.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));

export function readCsv(name) {
  const rows = [[]];
  let cell = '', quoted = false;
  const text = readFileSync(join(here, name), 'utf8');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === '\n') { rows.at(-1).push(cell); cell = ''; if (ch === '\n') rows.push([]); } else cell += ch;
  }
  const [head, ...body] = rows.filter(r => r.length);
  for (const r of body) if (r.length !== head.length) throw new Error(`${name}: ${r[0]} has ${r.length} cells, not ${head.length}`);
  return body.map(r => Object.fromEntries(head.map((key, i) => [key, r[i]])));
}

export const loadRegister = () => ({
  sources: readCsv('sources.csv'), clauses: readCsv('clauses.csv'), campuses: readCsv('campuses.csv'),
  scenarios: readCsv('scenarios.csv'), expected: JSON.parse(readFileSync(join(here, 'expected.json'), 'utf8')),
  gaps: JSON.parse(readFileSync(join(here, 'known-gaps.json'), 'utf8')),
});

// The winter contract needs #100 and #117, both in main. Null when this checkout doesn't have both.
export async function loadApi(code) {
  if (!existsSync(join(code, 'src/domain/orders.mjs')) || !existsSync(join(code, 'src/api/v2.mjs'))) return null;
  const use = file => import(pathToFileURL(join(code, file)));
  const [{ createCampusHandler }, { createMemoryStore }, { nightBefore }, { authorityEffects }] = await Promise.all([
    use('src/api/v2.mjs'), use('src/store/memory.mjs'), use('contracts/v2/read.mjs'), use('src/domain/orders.mjs')]);
  return authorityEffects.includes('BREAK_EXEMPT') ? { createCampusHandler, createMemoryStore, nightBefore, authorityEffects } : null;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
export const gradeOf = g => (ROMAN.includes(g) ? ROMAN.indexOf(g) + 1 : g);
const ALL = [...ROMAN.map(gradeOf), 'Nursery', 'Prep', 'PS', 'PP', 'PrePrimary', 'LKG', 'UKG'];
const listOf = text => text.split(',').filter(Boolean);
// "ALL-EXCEPT:X,XII" keeps the exception, because an order has its own field for it.
function classes(text) {
  if (text === 'ALL') return { grades: ALL, excluded: [] };
  if (text.startsWith('ALL-EXCEPT:')) return { grades: ALL, excluded: classes(text.slice(11)).grades };
  return { excluded: [], grades: listOf(text).flatMap(part => {
    const [from, to] = part.split('-').map(gradeOf);
    return to === undefined ? [from] : Array.from({ length: to - from + 1 }, (_, i) => from + i);
  }) };
}

// Register topic -> v2 fact. A family topic that isn't here never reaches a parent, and the sweep reports it.
const FACT = {
  lessons: c => ({ topic: 'lessons', value: c.value }),
  lesson_start: c => ({ topic: 'hours', slot: 'START', value: c.value }),
  lesson_end: c => ({ topic: 'hours', slot: 'END', value: c.value }),
  gate_close: c => ({ topic: 'hours', slot: 'GATE', value: c.value, force: c.force, audience: 'CAMPUS' }),
  requested_arrival: c => ({ topic: 'hours', slot: 'REPORT', value: c.value, force: c.force, audience: 'FAMILY_DROP_OFF' }),
  private_drop_off: c => ({ topic: 'hours', slot: 'REPORT', value: c.value, force: c.force, audience: 'FAMILY_DROP_OFF' }),
  private_pick_up: c => ({ topic: 'hours', slot: 'END', value: c.value, force: c.force, audience: 'FAMILY_PICK_UP' }),
  bus_offset: c => ({ topic: 'journey', service: 'DELAY', direction: c.direction === 'home' ? 'FROM_SCHOOL' : 'TO_SCHOOL', value: `${c.value} minutes later than the usual schedule` }),
  // A notice about the timetable, not a trip: no direction, delay or time goes with it.
  bus_schedule: c => ({ topic: 'transport', value: c.value }),
  uniform: c => ({ topic: 'preparation', activity: 'School day', item: 'uniform', audience: 'CAMPUS', obligation: c.force === 'RULE' ? 'REQUIRED' : 'REQUESTED', value: c.value }),
  hostel_return: () => ({ topic: 'event', value: 'HOSTEL_RETURN', audience: 'BOARDERS' }),
  session_start: () => ({ topic: 'event', value: 'SESSION_START', audience: 'CAMPUS' }),
  next_routine: () => ({ topic: 'event', value: 'ROUTINE_PENDING', audience: 'CAMPUS' }),
};
const ORDER = {
  'lessons HOLIDAY': 'VACATION', 'lessons IN_PERSON': 'IN_PERSON', 'lessons HYBRID': 'REQUIRE_HYBRID',
  'physical_classes STOPPED': 'STOP_IN_PERSON', 'online_classes REQUIRED': 'REQUIRE_ONLINE', 'remedial_instruction CHECK_TIMETABLE': 'REMEDIAL_CONTINUES',
  'vacation_exception BREAK_DOES_NOT_APPLY': 'BREAK_EXEMPT',
};

const isOrder = source => source.source_type.startsWith('authority');
const sourceOf = (register, id) => {
  const found = register.sources.find(s => s.source_id === id);
  if (!found) throw new Error(`${id} is not in sources.csv`);
  return found;
};
// For a school notice: printed end date first, then the reviewed limit. Never the day being asked about.
const endOf = (c, s) => c.effective_through || s.reviewed_through;

const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];
const daysOf = c => (c.weekdays ? listOf(c.weekdays).map(Number) : EVERY_DAY);
// These lines name no class, and mean nothing for a class and day the notice prints no hours for. So each is sent only
// where that same notice prints what it depends on. A uniform isn't here: "students" needs no hours to make sense.
const NEEDS = { bus_schedule: ['lesson_start', 'lesson_end'], requested_arrival: ['lesson_start'], gate_close: ['lesson_start'] };
// One part for each set of days; none means not sent.
function whereHoursArePrinted(register, c, s) {
  const printed = (topic, grade, day) => register.clauses.some(h => h.source_id === c.source_id && h.audience !== 'staff' && h.topic === topic
    && classes(h.grade_or_group).grades.includes(grade) && daysOf(h).includes(day) && h.effective_from <= c.effective_from && endOf(h, s) >= endOf(c, s));
  const parts = Map.groupBy(classes(c.grade_or_group).grades, grade => daysOf(c).filter(day => NEEDS[c.topic].every(topic => printed(topic, grade, day))).join());
  parts.delete('');
  return [...parts].map(([days, grades], i) => ({ id: parts.size > 1 ? `${c.clause_id}_${i + 1}` : c.clause_id, grades, weekdays: listOf(days).map(Number) }));
}
// RJ1-07_2 is the second part of RJ1-07. No id in the register has an underscore.
export const clauseIdOf = id => id.split('_')[0];

// The whole reviewed document, whatever day is asked about.
export function documentOf(register, sourceId, schoolId) {
  const s = sourceOf(register, sourceId);
  const issued = s.printed_issue_date || null;
  const facts = register.clauses.filter(c => c.source_id === sourceId && c.audience !== 'staff' && FACT[c.topic]).flatMap(c => {
    const fact = {
      id: c.clause_id, schoolId, issuer: schoolId, series: 'winter', issued, grades: classes(c.grade_or_group).grades,
      page: Number(c.page), anchor: c.printed_anchor, from: c.effective_from, through: endOf(c, s),
      ...(c.weekdays ? { weekdays: daysOf(c) } : {}), ...FACT[c.topic](c),
    };
    return NEEDS[c.topic] ? whereHoursArePrinted(register, c, s).map(part => ({ ...fact, ...part })) : [fact];
  });
  return entry(sourceId, s.official_url, s.sha256, issued, facts,
    s.academic_from ? { academicPeriod: { from: s.academic_from, through: s.academic_through } } : {});
}

export function entry(document, url, digest, issued, facts, extra = {}) {
  const blocks = new Map();
  for (const f of facts) {
    const key = `${f.page}|${f.anchor}`;
    if (!blocks.has(key)) blocks.set(key, { page: f.page, anchor: f.anchor, summary: `${f.anchor}, page ${f.page}`, topics: [] });
    if (!blocks.get(key).topics.includes(f.topic)) blocks.get(key).topics.push(f.topic);
  }
  return { document, series: 'winter', url, digest, issued, blocks: [...blocks.values()], facts, ...extra };
}

// One order record per printed instruction. The scope goes with it, so the API does the filtering.
// One office keeps one issuer id across its circulars.
export function ordersOf(register, sourceId, day) {
  const s = sourceOf(register, sourceId);
  return register.clauses.filter(c => c.source_id === sourceId && ORDER[`${c.topic} ${c.value}`]).map(c => {
    // The remedial line has no dates of its own. It is an exception to the break printed in the same sentence.
    const dated = c.effective_from ? c : register.clauses.find(d => d.effective_from && d.verified_quote === c.verified_quote) ?? c;
    const { grades, excluded } = classes(c.grade_or_group);
    return {
      id: c.clause_id, issuer: s.issuer_id, status: 'ACTIVE', day, area: s.area, institutionTypes: listOf(s.institution_types),
      grades, ...(excluded.length ? { excludedGrades: excluded } : {}), from: dated.effective_from,
      // An order with no printed end says so. Only the feed can end it.
      ...(dated.effective_through ? { through: dated.effective_through } : { openEnded: true }),
      // Left out unless it is known not to be the order itself. A signed order is for a person to confirm.
      ...(s.source_type === 'authority press release' ? { sourceType: 'PRESS_RELEASE' } : {}),
      effects: [ORDER[`${c.topic} ${c.value}`]], ...(c.other_condition === 'online wherever feasible' ? { qualifier: 'ONLINE_WHERE_FEASIBLE' } : {}),
      headline: c.verified_quote.slice(0, 240), url: s.official_url,
      issuedAt: `${s.printed_issue_date}T12:00:00Z`, fetchedAt: `${day}T00:30:00Z`, expiresAt: `${day}T18:00:00Z`,
    };
  });
}

// A separate in-memory school for one scenario. No network, no AWS, no live plan.
export async function openCampus(api, register, campusId, day, { documents = [], orderSource, orderSources = orderSource ? [orderSource] : [], feed = f => f } = {}) {
  const campus = register.campuses.find(c => c.campus_id === campusId);
  if (!campus) throw new Error(`${campusId} is not in campuses.csv`);
  const offices = new Map(orderSources.map(id => sourceOf(register, id)).map(s => [s.issuer_id, new URL(s.official_url).origin]));
  const policy = {
    schoolId: campusId, version: 'winter-test', area: campus.area, institutionType: campus.institution_type, grades: ALL,
    examKinds: ['UNIT'], reviewers: ['test-reviewer'], timeZone: 'Asia/Kolkata', documents,
    providers: [...offices].map(([issuer, origin]) => ({ issuer, origin, kind: 'AUTHORITY', maxAgeSeconds: 86400,
      effects: api.authorityEffects.filter(e => !e.startsWith('CAMPUS_')) })),
  };
  const store = api.createMemoryStore();
  await store.seedSchool(campusId);
  const seam = { ...store, commitCampus: command => store.commitRevision(command) };
  const handler = api.createCampusHandler(seam, {
    readPolicy: async id => (id === campusId ? policy : null), clock: () => new Date(`${day}T01:00:00Z`), audit() {},
    // The feed is present for every school that names this source, also where it must not apply.
    // Each office was checked half an hour before the question, whether or not it had an order.
    readOrders: async () => orderSources.length && feed({ schoolId: campusId, day, area: policy.area, policyVersion: policy.version,
      checkedAt: Object.fromEntries([...offices.keys()].map(issuer => [issuer, `${day}T00:30:00Z`])),
      records: orderSources.flatMap(id => ordersOf(register, id, day)) }),
  });
  const call = async (method, route, params = {}, body, key) => {
    const r = await handler({
      routeKey: `${method} /v2/schools/{schoolId}/${route}`, pathParameters: { schoolId: campusId, ...params }, body: body && JSON.stringify(body),
      headers: { 'idempotency-key': key }, requestContext: { authorizer: { iam: { userArn: 'test-reviewer' } } },
    }, { awsRequestId: 'test' });
    return { http: r.statusCode, data: JSON.parse(r.body) };
  };
  const command = (doc, draftVersion, expectedRevision) => ['POST', 'notices/{noticeId}/publish', { noticeId: doc.document },
    { draftVersion, expectedRevision, reviewedClauses: doc.facts.map(f => f.id) }, `${doc.document}-key`];
  const family = children => call('POST', 'plans/resolve', {}, { day, children: children.map(([grade, lessonScheduled], i) => (
    { ref: `child${i}`, grade, lessonScheduled, exam: { kind: 'UNIT', originalDate: day, scheduled: 'NO' } })) });
  return {
    seam, head: () => store.readHead(campusId),
    async publish(doc, change = n => n) {
      const notice = change({ schoolId: campusId, policyVersion: policy.version, document: doc.document, issued: doc.issued, sourceUrl: doc.url, sourceDigest: doc.digest, clauses: structuredClone(doc.facts) });
      const draft = await call('POST', 'notices', {}, notice);
      return draft.http === 201 ? call(...command(doc, draft.data.draftVersion, (await store.readHead(campusId)).revision)) : draft;
    },
    retry: (doc, draftVersion, expectedRevision) => call(...command(doc, draftVersion, expectedRevision)),
    family,
    plan: (grade, lessonScheduled) => family([[grade, lessonScheduled]]),
    evidence: (revision, clauseId) => call('GET', 'revisions/{revision}/evidence/{clauseId}', { revision: String(revision), clauseId }),
  };
}

const cite = x => (x.evidence?.length ? ` <${[...x.evidence].sort().join(',')}>` : '');
const value = x => (x.state === 'KNOWN' ? x.value : x.state);
const words = (...parts) => parts.filter(Boolean).join(' ');

// Every fact in the answer as one line with its evidence. Nothing is dropped, so nothing can hide.
export function linesOf(api, { http, data }, boarding) {
  if (http !== 200) return { http, ...data };
  const child = data.children[0];
  const pack = p => words(p.item, value(p), p.obligation, p.condition === 'IF_ATTENDING_CAMPUS' || !p.condition ? '' : p.condition) + cite(p);
  const known = boarding === 'UNKNOWN' ? undefined : boarding;
  return {
    http, revision: data.revision, asOf: data.asOf, action: child.action, lessons: value(child.lessons) + cite(child.lessons),
    hours: child.hours.map(h => words(h.slot, value(h), h.audience, h.force) + cite(h)).sort(),
    transport: value(child.transport) + cite(child.transport),
    journey: child.journey.map(j => words(j.direction, j.service, value(j)) + cite(j)).sort(),
    pack: child.preparation.map(pack).sort(), packIfAttending: (child.conditionalPreparation ?? []).map(pack).sort(),
    events: (child.events ?? []).map(e => words(value(e), e.day, e.audience) + cite(e)).sort(),
    authority: child.advice.authorityAction ?? null, advice: child.advice.status, travel: child.advice.showTravel,
    orders: child.advice.items.map(o => words(o.id, o.effects?.join('+') ?? o.effect, o.qualifier, o.area, `${o.from}..${o.through ?? (o.openEnded ? '' : 'NO_END')}`, o.sourceType, o.supersedes && `replaces ${o.supersedes}`)).sort(),
    // What the phone shows. Boarding is decided there and is never sent to the API.
    device: api.nightBefore(child, { boarding: known, now: new Date(`${data.day}T01:00:00Z`) }).map(l => `${l.label}: ${l.text}${cite(l)}${l.orderId ? ` [${l.orderId}]` : ''}`),
  };
}
