// Runs the scenarios and compares each answer, whole, with expected.json.
import { isDeepStrictEqual } from 'node:util';
import { clauseIdOf, documentOf, entry, gradeOf, linesOf, openCampus } from './adapter.mjs';

const NONE = { transport: 'UNKNOWN', hours: [], journey: [], pack: [], packIfAttending: [], events: [], orders: [], device: [], authority: null, advice: 'UNKNOWN', travel: false };
const META = ['never', 'neverOnDevice', 'imports', 'guard'];
const WITHHELD = new Set(['CHECK_SCHOOL', 'CHECK_TIMETABLE', 'UNSUPPORTED_DAY', 'UNSUPPORTED_GRADE']);

// Made-up later notices, built from a real fact so that only the named part differs.
function synthetic(doc, issued, from, change) {
  const id = `SYN${issued.replaceAll('-', '')}`;
  const { weekdays, ...base } = from;
  return entry(id, 'https://synthetic.example.org/notice', 'a'.repeat(64), issued, [{ ...base, id: `${id}-1`, issued, ...change }]);
}
function laterNotice(s, doc, day) {
  const campusLessons = doc.facts.find(f => f.topic === 'lessons' && f.value === 'IN_PERSON');
  const today = { from: day, through: day };
  switch (s.kind) {
    case 'SAME_DAY_CONFLICT': return synthetic(doc, doc.issued, campusLessons, { ...today, value: 'ONLINE' });
    case 'ONE_CLASS_CORRECTION': return synthetic(doc, day, campusLessons, { ...today, value: 'ONLINE', grades: [campusLessons.grades[0]] });
    case 'BUS_CORRECTION': return synthetic(doc, day, doc.facts.find(f => f.topic === 'journey' && f.direction === 'TO_SCHOOL'), { ...today, value: '20 minutes later than the usual schedule' });
    default: return /CORRECTION|AFTER_APPROVAL/.test(s.kind) ? synthetic(doc, day, campusLessons, { ...today, value: 'ONLINE' }) : null;
  }
}
const badAnchor = n => ({ ...n, clauses: n.clauses.map((c, i) => (i ? c : { ...c, anchor: 'Not in the notice' })) });

async function run(api, register, s) {
  const day = s.target_day, [first, second] = s.source_ids.split('+');
  const done = [];
  if (['AUTHORITY', 'OTHER_AREA'].includes(s.kind)) {
    const campus = await openCampus(api, register, s.campus_id, day, { orderSource: first });
    return { campus, done, answer: await campus.plan(gradeOf(s.grade), s.lesson_scheduled) };
  }
  const doc = documentOf(register, first, s.campus_id);
  const later = laterNotice(s, doc, day);
  const order = s.kind === 'CORRECTION_THEN_OLD' ? [later, doc] : [doc, later].filter(Boolean);
  const registered = order.filter(d => !(s.kind === 'UNKNOWN_SOURCE' || (s.kind === 'UNKNOWN_SOURCE_AFTER_APPROVAL' && d === later)))
    .map(d => (s.kind === 'MISSING_BLOCK' ? { ...d, blocks: d.blocks.slice(1) } : d));
  const campus = await openCampus(api, register, s.campus_id, day, { documents: registered, orderSource: s.kind === 'ORDER_CONFLICT' ? second : undefined });
  let guard;
  for (const d of order) {
    const spoil = s.kind === 'MISSING_CITATION' || (s.kind === 'BAD_ANCHOR_AFTER_APPROVAL' && d === later);
    const before = await campus.head();
    const r = await campus.publish(d, spoil ? badAnchor : undefined);
    done.push(r.http === 200 ? `${d.document} 200` : `${d.document} ${r.http} ${r.data.error}`);
    if (r.http !== 200) guard = isDeepStrictEqual(await campus.head(), before) ? 'HEAD_UNCHANGED' : 'HEAD_CHANGED';
    if (s.kind === 'DUPLICATE') {
      const head = await campus.head();
      guard = isDeepStrictEqual(await campus.retry(d, 1, 0), r) && isDeepStrictEqual(await campus.head(), head) ? 'RETRY_RECEIPT_IDENTICAL' : 'RETRY_CHANGED';
    }
  }
  if (s.kind === 'LOST_EVIDENCE') {
    const read = campus.seam.readHead, lost = doc.facts.find(f => f.topic === 'lessons' && f.grades.includes(gradeOf(s.grade))).id;
    campus.seam.readHead = async id => { const head = await read(id); delete head.evidence[lost]; return head; };
  }
  return { campus, done, guard, answer: await campus.plan(gradeOf(s.grade), s.lesson_scheduled) };
}

// Each citation is opened through the API and compared with the register.
async function checkCitations(register, campus, answer, lines) {
  const wrong = [];
  const cited = new Set([...JSON.stringify(lines).matchAll(/<([^>]+)>/g)].flatMap(m => m[1].split(',')));
  for (const id of cited) {
    if (id.startsWith('SYN')) continue;
    const clause = register.clauses.find(c => c.clause_id === clauseIdOf(id)), source = register.sources.find(s => s.source_id === clause?.source_id);
    const { http, data } = await campus.evidence(answer.data.revision, id);
    if (http !== 200 || !source || data.url !== source.official_url || data.sourceDigest !== source.sha256
      || data.issued !== (source.printed_issue_date || null) || data.page !== Number(clause.page) || data.anchor !== clause.printed_anchor) wrong.push(`evidence ${id} doesn't open or doesn't match`);
  }
  for (const o of answer.data.children[0].advice.items) {
    const clause = register.clauses.find(c => c.clause_id === o.id), source = register.sources.find(s => s.source_id === clause?.source_id);
    if (!source || o.url !== source.official_url || !clause.verified_quote.startsWith(o.headline)) wrong.push(`order ${o.id} doesn't match its source`);
  }
  return wrong;
}

function compare(expected, seen, gap) {
  const failures = [];
  const { never = [], neverOnDevice = [], imports = [], guard, ...want } = expected;
  const full = want.http === 200 ? { ...NONE, ...want } : want;
  const { imports: gotImports, guard: gotGuard, ...got } = seen;
  for (const key of new Set([...Object.keys(full), ...Object.keys(got)])) {
    if (Array.isArray(full[key]) && Array.isArray(got[key])) {
      const allowed = gap?.extra?.[key] ?? [];
      for (const line of got[key]) if (!full[key].includes(line) && !allowed.includes(line)) failures.push(`extra ${key}: ${line}`);
      for (const line of full[key]) if (!got[key].includes(line)) failures.push(`missing ${key}: ${line}`);
      for (const line of allowed) if (!got[key].includes(line)) failures.push(`known gap is gone, remove it: ${line}`);
      if (new Set(got[key]).size !== got[key].length) failures.push(`repeated ${key}`);
    } else if (!isDeepStrictEqual(full[key], got[key])) failures.push(`${key}: expected ${JSON.stringify(full[key])}, got ${JSON.stringify(got[key])}`);
  }
  const { device, ...answer } = got;
  for (const text of never) if (JSON.stringify(answer).includes(text)) failures.push(`must never say: ${text}`);
  for (const text of neverOnDevice) if (JSON.stringify(device ?? []).includes(text)) failures.push(`must never show: ${text}`);
  if (!isDeepStrictEqual(imports, gotImports)) failures.push(`imports: expected ${imports}, got ${gotImports}`);
  if (guard !== gotGuard) failures.push(`guard: expected ${guard}, got ${gotGuard}`);
  return failures;
}

export async function checkScenarios(api, register) {
  const results = [];
  const { cases } = register.expected;
  for (const id of Object.keys(cases)) if (!register.scenarios.some(s => s.case_id === id)) results.push({ case_id: id, set: '-', verdict: 'NOT_RUN', failures: ['no scenario'] });
  for (const s of register.scenarios) {
    let seen = {}, failures;
    try {
      if (!cases[s.case_id]) throw new Error('no expected answer');
      const { campus, done, guard, answer } = await run(api, register, s);
      seen = { ...linesOf(api, answer, s.boarding), imports: done, guard };
      const gap = register.gaps.cases[s.case_id];
      failures = compare(cases[s.case_id], seen, gap);
      if (gap?.now) failures = failures.length ? compare({ ...gap.now, never: cases[s.case_id].never }, seen) : ['known gap is gone, remove it'];
      if (answer.http === 200 && s.kind !== 'LOST_EVIDENCE') failures.push(...await checkCitations(register, campus, answer, seen));
    } catch (error) { failures = [`stopped: ${error.message}`]; }
    const action = seen.action ?? seen.error ?? 'NO_ANSWER', withheld = WITHHELD.has(action);
    const verdict = s.expected_action === 'WITHHOLD' ? (withheld ? 'CORRECTLY_WITHHELD' : 'WRONG_CONFIDENT')
      : action === s.expected_action ? 'CORRECT_ACTION' : withheld || action === 'NO_ANSWER' ? 'UNSUPPORTED_INPUT' : 'WRONG_CONFIDENT';
    results.push({ case_id: s.case_id, set: s.set, observed_action: action, authority: seen.authority ?? '', verdict, known_gap: register.gaps.cases[s.case_id] ? 'yes' : '', failures, seen });
  }
  return results;
}

// Siblings in one request must each get what they get alone.
export async function checkFamilies(api, register) {
  const failures = [], groups = Map.groupBy(register.scenarios.filter(s => ['SCHOOL', 'AUTHORITY'].includes(s.kind)), s => `${s.campus_id} ${s.target_day}`);
  let checked = 0;
  for (const [name, all] of groups) {
    const family = all.slice(0, 5);
    if (family.length < 2) continue;
    const { campus } = await run(api, register, family[0]);
    const together = await campus.family(family.map(s => [gradeOf(s.grade), s.lesson_scheduled]));
    for (const [i, s] of family.entries()) {
      const alone = await run(api, register, s);
      const part = together.http === 200 ? { http: 200, data: { ...together.data, children: [together.data.children[i]] } } : together;
      if (alone.answer.http !== 200 && together.http === 200) {
        const { authorityAction, items } = part.data.children[0].advice;
        if (authorityAction || items.length) failures.push(`${name}: ${s.case_id} gets a sibling's order`);
      } else if (!isDeepStrictEqual(linesOf(api, part, s.boarding), linesOf(api, alone.answer, s.boarding))) failures.push(`${name}: ${s.case_id} differs when asked with siblings`);
      checked++;
    }
  }
  return { checked, failures };
}

const days = (from, through) => Array.from({ length: Math.min(8, (Date.parse(through) - Date.parse(from)) / 86400000 + 1) }, (_, i) => new Date(Date.parse(from) + i * 86400000).toISOString().slice(0, 10));

// Each family instruction on its own: does its exact line reach a parent, for exactly the printed classes?
export async function checkClauses(api, register) {
  const failures = [];
  const family = register.clauses.filter(c => c.audience !== 'staff');
  const { clauses: expected } = register.expected;
  for (const id of Object.keys(expected)) if (!family.some(c => c.clause_id === id)) failures.push(`${id}: not in the register`);
  for (const c of family) {
    const want = expected[c.clause_id];
    try {
      const s = register.sources.find(x => x.source_id === c.source_id), order = s.source_type.startsWith('authority');
      const campusId = c.campus_id || register.campuses.find(x => x.fictional === 'yes' && x.area === s.area).campus_id;
      const from = c.effective_from || register.clauses.find(d => d.effective_from && d.verified_quote === c.verified_quote).effective_from;
      // The hour of issue isn't printed, so an order is only asked about from the day after it.
      const day = days(from, c.effective_through || s.reviewed_through || '2100-01-01').find(d => (!order || d > s.printed_issue_date)
        && (!c.weekdays || c.weekdays.split(',').includes(String(new Date(d).getUTCDay() || 7))));
      const doc = !order && documentOf(register, c.source_id, campusId);
      const campus = await openCampus(api, register, campusId, day, order ? { orderSource: c.source_id } : { documents: [doc] });
      if (doc && (await campus.publish(doc)).http !== 200) throw new Error('document refused');
      const reached = [];
      for (const grade of GRADES) {
        const lines = linesOf(api, await campus.plan(grade, 'YES'), 'BOARDER');
        const found = [lines.lessons, lines.hours, lines.transport, lines.journey, lines.pack, lines.packIfAttending, lines.events, lines.orders].flat().filter(Boolean)
          .map(l => l.replace(/<(.+)>/, (_, ids) => `<${ids.split(',').map(clauseIdOf).join(',')}>`))
          .filter(l => l.match(/<(.+)>/)?.[1].split(',').includes(c.clause_id) || l.startsWith(`${c.clause_id} `));
        if (!found.length) continue;
        reached.push(grade);
        if (!want) failures.push(`${c.clause_id}: now reaches a parent, update mapping.csv`);
        else if (!isDeepStrictEqual(found, [want.line])) failures.push(`${c.clause_id}: ${found.join(' + ')} instead of ${want.line}`);
      }
      if (want && !isDeepStrictEqual(new Set(reached), new Set(want.grades))) failures.push(`${c.clause_id}: reaches ${reached.join(',') || 'nobody'} instead of ${want.grades.join(',')}`);
      if (want === undefined) failures.push(`${c.clause_id}: no expected line`);
    } catch (error) { failures.push(`${c.clause_id}: ${error.message}`); }
  }
  return failures;
}
const GRADES = [...Array.from({ length: 12 }, (_, i) => i + 1), 'Nursery', 'Prep', 'PS', 'PP', 'PrePrimary', 'LKG', 'UKG'];
