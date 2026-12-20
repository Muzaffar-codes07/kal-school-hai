// Runs the winter scenarios through the v2 campus API in memory. No network, no AWS, no live plan.
// Usage: node review/winter/replay.mjs [checkout that has src/api/v2.mjs] [--write]
// It reads schools, dates and classes from the CSV files only. Expected answers (scenarios.csv)
// are written from the notices; this prints what the code answered and never edits them.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve as path } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const args = process.argv.slice(2);
const code = path(args.find(a => !a.startsWith('--')) ?? join(here, '../..'));
if (!existsSync(join(code, 'src/api/v2.mjs'))) {
  console.error(`No src/api/v2.mjs in ${code}. The v2 campus API is in #100: pass a checkout that has it.`);
  process.exit(2);
}
const use = file => import(pathToFileURL(join(code, file)));
const { createCampusHandler } = await use('src/api/v2.mjs');
const { createMemoryStore } = await use('src/store/memory.mjs');

function readCsv(name) {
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
  return body.map(r => Object.fromEntries(head.map((key, i) => [key, r[i]])));
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const grade = g => (ROMAN.includes(g) ? ROMAN.indexOf(g) + 1 : g);
const ALL = [...ROMAN.map(grade), 'Nursery', 'Prep', 'PS', 'PP', 'PrePrimary'];
function grades(text) {
  if (text === 'ALL') return ALL;
  if (text.startsWith('ALL-EXCEPT:')) { const out = grades(text.slice(11)); return ALL.filter(g => !out.includes(g)); }
  return text.split(',').filter(Boolean).flatMap(part => {
    const [from, to] = part.split('-').map(grade);
    return to === undefined ? [from] : Array.from({ length: to - from + 1 }, (_, i) => from + i);
  });
}
const runsOn = (c, day) => !c.weekdays || (c.weekdays === 'Sat') === (new Date(`${day}T00:00:00Z`).getUTCDay() === 6);

// Register topic -> v2 clause fields. A topic that isn't here can't be sent to the v2 API.
const MAP = {
  lessons: c => ({ topic: 'lessons', value: c.value }),
  lesson_start: c => ({ topic: 'hours', slot: 'START', value: c.value }),
  lesson_end: c => ({ topic: 'hours', slot: 'END', value: c.value }),
  gate_close: c => ({ topic: 'hours', slot: 'GATE', value: c.value }),
  requested_arrival: c => ({ topic: 'hours', slot: 'REPORT', value: c.value }),
  bus_offset: c => ({ topic: 'journey', service: 'DELAY', direction: c.direction === 'home' ? 'FROM_SCHOOL' : 'TO_SCHOOL', value: `${c.value} minutes later than the usual schedule` }),
  uniform: c => ({ topic: 'preparation', activity: 'School day', item: 'uniform', audience: 'CAMPUS', obligation: 'REQUIRED', value: c.value }),
};

const sources = new Map(readCsv('sources.csv').map(s => [s.source_id, s]));
const register = readCsv('clauses.csv');

// One reviewed document for the v2 registry. An open-ended or weekday instruction is sent for the
// test day only: no end date is made up.
function documentFor(sourceId, campus, day) {
  const s = sources.get(sourceId);
  const unsupported = [];
  const facts = [];
  for (const c of register.filter(r => r.source_id === sourceId)) {
    if (!MAP[c.topic]) { unsupported.push(c); continue; }
    const open = !c.effective_through || c.weekdays;
    if (open && (c.effective_from > day || !runsOn(c, day))) continue;
    facts.push({
      id: c.clause_id, schoolId: campus, issuer: campus, series: 'winter', issued: s.printed_issue_date || c.effective_from,
      grades: grades(c.grade_or_group), page: Number(c.page), anchor: c.printed_anchor,
      from: open ? day : c.effective_from, through: open ? day : c.effective_through, ...MAP[c.topic](c),
    });
  }
  return { unsupported, entry: entry(sourceId, s.official_url, s.sha256, facts) };
}

function entry(document, url, digest, facts) {
  const issued = facts.map(f => f.issued).sort()[0];
  for (const f of facts) f.issued = issued;
  const blocks = new Map();
  for (const f of facts) {
    const key = `${f.page}|${f.anchor}`;
    if (!blocks.has(key)) blocks.set(key, { page: f.page, anchor: f.anchor, summary: 'Reviewed clause', topics: [] });
    if (!blocks.get(key).topics.includes(f.topic)) blocks.get(key).topics.push(f.topic);
  }
  return { document, series: 'winter', url, digest, issued, blocks: [...blocks.values()], facts };
}

async function campusApi(schoolId, documents, { day, order, timeZone = 'Asia/Kolkata' }) {
  const clock = () => new Date(`${day}T01:00:00Z`);
  const policy = {
    schoolId, version: 'winter-test', area: 'test-area', grades: ALL, examKinds: ['UNIT'], reviewers: ['test-reviewer'], timeZone, documents,
    providers: order ? [{ issuer: order.issuer, kind: 'AUTHORITY', origin: new URL(order.record.url).origin, maxAgeSeconds: 86400, effects: ['CAMPUS_CLOSED', 'CAMPUS_OPEN'] }] : [],
  };
  const store = createMemoryStore();
  await store.seedSchool(schoolId);
  const handler = createCampusHandler({ ...store, commitCampus: command => store.commitRevision(command) }, {
    readPolicy: async id => (id === schoolId ? policy : null), clock, audit() {},
    readOrders: async () => order && { schoolId, day, area: policy.area, policyVersion: policy.version, records: [order.record] },
  });
  const call = async (route, body, noticeId, key) => {
    const r = await handler({
      routeKey: `POST /v2/schools/{schoolId}/${route}`, pathParameters: { schoolId, noticeId }, body: JSON.stringify(body),
      headers: { 'idempotency-key': key }, requestContext: { authorizer: { iam: { userArn: 'test-reviewer' } } },
    }, { awsRequestId: 'test' });
    return { status: r.statusCode, data: JSON.parse(r.body) };
  };
  let revision = 0;
  return {
    async publish(doc, key = `${doc.document}-1`, change = n => n) {
      const notice = change({ schoolId, policyVersion: policy.version, document: doc.document, issued: doc.issued, sourceUrl: doc.url, sourceDigest: doc.digest, clauses: structuredClone(doc.facts) });
      const draft = await call('notices', notice);
      if (draft.status !== 201) return draft;
      const done = await call('notices/{noticeId}/publish', { draftVersion: draft.data.draftVersion, expectedRevision: revision, reviewedClauses: notice.clauses.map(c => c.id) }, doc.document, key);
      if (done.status === 200) revision = done.data.revision ?? revision + 1;
      return done;
    },
    // Repeats an already answered publication, as a retry would.
    repeat: (doc, key = `${doc.document}-1`) => call('notices/{noticeId}/publish', { draftVersion: 1, expectedRevision: 0, reviewedClauses: doc.facts.map(c => c.id) }, doc.document, key),
    plan: s => call('plans/resolve', { day, children: [{ ref: 'child', grade: grade(s.grade), lessonScheduled: s.lesson_scheduled, exam: { kind: 'UNIT', originalDate: day, scheduled: 'NO' } }] }),
  };
}

function orderRecord(sourceId, day) {
  const s = sources.get(sourceId);
  const c = register.find(r => r.source_id === sourceId);
  return { issuer: 'authority', record: {
    id: sourceId, issuer: 'authority', grades: grades(c.grade_or_group), status: 'ACTIVE', day, effect: 'CAMPUS_CLOSED', headline: c.verified_quote.slice(0, 200), url: s.official_url,
    issuedAt: `${s.printed_issue_date}T12:00:00Z`, fetchedAt: `${day}T00:30:00Z`, expiresAt: `${day}T18:00:00Z`,
  } };
}

const synthetic = (doc, day, issued, value) => entry(`SYN${issued.replaceAll('-', '')}`, 'https://synthetic.example.org/notice', 'a'.repeat(64),
  [{ ...doc.facts.find(f => f.topic === 'lessons' && f.value === 'IN_PERSON'), id: `SYN${issued.replaceAll('-', '')}-1`, issued, value, from: day, through: day }]);

async function observe(s) {
  const ids = s.source_ids.split('+');
  const day = s.target_day;
  const gaps = [];
  if (s.kind === 'AUTHORITY' || s.kind === 'OTHER_AREA') {
    // No school notice exists in these cases, only a district order.
    const order = s.kind === 'AUTHORITY' && orderRecord(ids[0], day);
    const inForce = register.some(c => c.source_id === ids[0] && c.topic === 'lessons' && c.effective_from <= day && day <= c.effective_through);
    const api = await campusApi(s.campus_id, [], { day, order: inForce && order });
    return { plan: await api.plan(s), gaps };
  }
  const { entry: doc, unsupported } = documentFor(ids[0], s.campus_id, day);
  gaps.push(...unsupported.filter(c => c.audience !== 'staff' && grades(c.grade_or_group).includes(grade(s.grade)) && c.effective_from <= day && (!c.effective_through || day <= c.effective_through)).map(c => `${c.clause_id} ${c.topic}`));
  const later = ['CORRECTION_THEN_OLD', 'OLD_THEN_CORRECTION'].includes(s.kind) && synthetic(doc, day, day, 'ONLINE');
  const same = s.kind === 'SAME_DAY_CONFLICT' && synthetic(doc, day, doc.issued, 'ONLINE');
  const order = s.kind === 'ORDER_CONFLICT' ? orderRecord(ids[1], day) : null;
  const known = s.kind !== 'UNKNOWN_SOURCE';
  const api = await campusApi(s.campus_id, [known && doc, later, same].filter(Boolean), { day, order });
  const sequence = s.kind === 'CORRECTION_THEN_OLD' ? [later, doc] : [doc, later, same].filter(Boolean);
  let refused = null;
  for (const item of sequence) {
    const r = await api.publish(item, undefined, s.kind === 'MISSING_CITATION' ? n => ({ ...n, clauses: n.clauses.map((c, i) => (i ? c : { ...c, anchor: 'Not in the notice' })) }) : undefined);
    if (r.status === 200) continue;
    refused = r.data.error;
    // Only these two kinds should be refused. Nothing to send (no clause the API can hold) is a gap, not a pass.
    if (!['MISSING_CITATION', 'UNKNOWN_SOURCE'].includes(s.kind) && item.facts.length) throw new Error(`${s.case_id}: ${item.document} refused with ${refused}`);
  }
  if (s.kind === 'DUPLICATE') {
    const again = await api.repeat(doc);
    if (again.status !== 200) throw new Error(`${s.case_id}: the retry answered ${again.data.error}`);
  }
  return { plan: await api.plan(s), gaps, refused };
}

function factsOf(data, gaps, refused) {
  const child = data.children?.[0];
  const out = { revision: data.revision, refused: refused ? 'yes' : undefined };
  for (const h of child?.hours ?? []) if (h.state === 'KNOWN') out[h.slot] = h.value;
  for (const j of child?.journey ?? []) if (j.state === 'KNOWN') out[j.direction] = j.value.split(' ')[0];
  if (child?.preparation?.some(p => p.item === 'uniform' && p.state === 'KNOWN')) out.uniform = 'yes';
  if (child?.advice) out.advice = child.advice.status === 'CHECK_BOTH_SOURCES' ? 'CHECK_BOTH_SOURCES' : 'NO_CONFLICT';
  return out;
}

const WITHHELD = new Set(['CHECK_SCHOOL', 'CHECK_TIMETABLE', 'UNSUPPORTED_DAY', 'UNSUPPORTED_GRADE']);
const results = [];
for (const s of readCsv('scenarios.csv')) {
  const { plan, gaps, refused } = await observe(s);
  const action = plan.data.children?.[0].action ?? plan.data.error;
  const facts = factsOf(plan.data, gaps, refused);
  const missing = s.expected_facts.split(';').filter(Boolean).filter(f => { const [k, v] = f.split('='); return String(facts[k]) !== v; });
  const withheld = WITHHELD.has(action);
  const verdict = s.expected_action === 'WITHHOLD' ? (withheld ? 'CORRECTLY_WITHHELD' : 'WRONG_CONFIDENT')
    : action === s.expected_action ? 'CORRECT_ACTION' : withheld ? 'UNSUPPORTED_INPUT' : 'WRONG_CONFIDENT';
  results.push({ case_id: s.case_id, expected_action: s.expected_action, observed_action: action, verdict, missing_facts: missing.join(';'), clauses_v2_cannot_hold: gaps.join(';') });
}
const cols = Object.keys(results[0]);
const csv = [cols, ...results.map(r => cols.map(c => r[c]))].map(r => r.map(v => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v)).join(',')).join('\n') + '\n';
if (args.includes('--write')) writeFileSync(join(here, 'results.csv'), csv);
console.table(results);
const count = v => results.filter(r => r.verdict === v).length;
console.log(`${results.length} cases: ${count('CORRECT_ACTION')} correct actions, ${count('CORRECTLY_WITHHELD')} correctly withheld, ${count('UNSUPPORTED_INPUT')} unsupported, ${count('WRONG_CONFIDENT')} wrong confident answers, ${results.filter(r => r.missing_facts).length} with a printed fact missing`);
process.exitCode = count('WRONG_CONFIDENT') ? 1 : 0;
