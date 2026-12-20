import { nightBefore, tonight } from '../../contracts/v2/read.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { CreateTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { markTable } from './generation.mjs';
import { createPolicyAdmin } from './policy-admin.mjs';
import { activatePolicy, inspectPolicy, policyDigest, reviewedNotice } from './registry.mjs';
import { requireThat } from './errors.mjs';
import { createMemoryStore } from '../store/memory.mjs';
import { createDynamoStore } from '../store/dynamodb.mjs';
import { createAwsHandler, createCampusHandler } from './v2.mjs';

const load = name => JSON.parse(readFileSync(new URL('../../contracts/v2/' + name + '.json', import.meta.url)));
const clock = () => new Date('2027-01-07T14:05:00Z');
const resolve = 'plans/resolve';
const publish = 'notices/{noticeId}/publish';
const history = 'revisions/{revision}/evidence/{clauseId}';
const command = (notice, expectedRevision = 0) => ({
  draftVersion: 1, expectedRevision, reviewedClauses: notice.clauses.map(c => c.id),
});

function api(handler, schoolId) {
  return async (path, body, { id = 'event-day', key = 'receipt', user = 'fixture-reviewer', params } = {}) => {
    const response = await handler({
      routeKey: (body ? 'POST' : 'GET') + ' /v2/schools/{schoolId}/' + path,
      pathParameters: { schoolId, noticeId: id, ...params },
      body: JSON.stringify(body), headers: { 'idempotency-key': key },
      requestContext: { authorizer: { iam: { userArn: user } } },
    }, { awsRequestId: 'sample-id' });
    return { code: response.statusCode, data: JSON.parse(response.body), headers: response.headers };
  };
}

// The memory store's commit has no await. The policy check and write are synchronous.
function fixtureStore(current) {
  const store = createMemoryStore();
  return { ...store, commitCampus(command, notice, policy) {
    requireThat(policyDigest(current(command.schoolId)) === policyDigest(policy), 'STALE_POLICY');
    return store.commitRevision(command);
  } };
}

async function setup() {
  const store = fixtureStore(() => policy);
  const policy = load('policy'), notice = load('notice'), feed = load('signals'), traffic = load('traffic');
  await store.seedSchool(policy.schoolId);
  const audit = [], orders = load('signals');
  const handler = createCampusHandler(store, {
    readPolicy: async id => id === policy.schoolId ? policy : null,
    readSignals: async () => feed, readOrders: async () => orders, readTraffic: async () => traffic, audit: entry => audit.push(entry), clock,
  });
  return { call: api(handler, policy.schoolId), notice, policy, feed, orders, traffic, store, audit };
}

async function submit(call, notice) {
  assert.equal((await call('notices', notice)).code, 201);
  assert.equal((await call(publish, command(notice), { id: notice.document })).code, 200);
}

test('night-before example, cited kit, online sibling, separate buses and minimal logging', async () => {
  const { call, notice, audit } = await setup();
  assert.equal((await call(resolve, load('request'))).data.error, 'UNSUPPORTED_DAY');
  await submit(call, notice);
  const response = await call(resolve, load('request'));
  assert.deepEqual(response.data, load('response'));
  assert.equal(response.headers['x-request-id'], 'sample-id');
  assert.deepEqual(audit, [{ requestId: 'sample-id', schoolId: notice.schoolId, revision: 1 }]);
  assert.equal((await call(resolve, { ...load('request'), day: '2027-01-09' })).data.error, 'UNSUPPORTED_DAY');
  assert.equal((await call(resolve, { ...load('request'), home: 'private' })).code, 422);
  assert.equal(audit.length, 1);
});

test('S20 review candidate adds four cited campus items without changing either replay decision', async () => {
  const kit = load('s20-preparation');
  const read = path => JSON.parse(readFileSync(new URL('../../' + path + '.json', import.meta.url)));
  const source = read('examples/S20');
  const { document, schoolId, issued, sourceUrl, clauses } = read('contracts/notices/S20');
  const { from, through, grades, activity, audience, obligation } = kit;
  assert.equal(kit.status, 'PENDING_REVIEW');
  assert.equal(kit.sourceDigest, source.source.sha256);
  assert.equal(kit.document, document);
  assert.equal(sourceUrl, source.source.url);
  const facts = [...clauses];
  for (const item of kit.items) {
    const fact = source.facts.find(f => f.factId === item.id);
    assert.deepEqual([item.page, item.anchor, fact.obligation], [fact.page, fact.anchor, 'mandatory']);
    facts.push({ ...item, schoolId, issued, issuer: schoolId, series: 'winter', topic: 'preparation',
      from, through, grades, activity, audience, obligation });
  }
  // Only this in-memory test supplies a reviewer. The candidate is not an activation policy.
  const evidence = read('contracts/evidence');
  const blocks = [...new Set(facts.map(f => f.anchor))].map(anchor => {
    const group = facts.filter(f => f.anchor === anchor);
    return { anchor, page: 1, topics: [...new Set(group.map(f => f.topic))],
      summary: group.map(f => evidence[f.id]?.summary ?? f.value).join(' ') };
  });
  const policy = { schoolId, version: 's20-trial', area: 'delhi', grades, examKinds: ['UNIT'],
    reviewers: ['fixture-reviewer'], timeZone: 'Asia/Kolkata', providers: [],
    documents: [{ document, series: 'winter', url: sourceUrl, issued, digest: kit.sourceDigest, facts, blocks }] };
  inspectPolicy(policy);
  const store = fixtureStore(() => policy);
  await store.seedSchool(schoolId);
  const call = api(createCampusHandler(store, { readPolicy: () => policy, audit() {} }), schoolId);
  await submit(call, reviewedNotice(policy, document));
  const { data } = await call(resolve, read('contracts/requests/family'));
  const [campus, hybrid] = data.children;
  assert.deepEqual(data.children.map(c => c.action), ['GO_FOR_CLASS', 'HYBRID']);
  assert.equal(campus.exam.newDate, '2026-01-22');
  assert.equal(campus.pickupTime, null);
  assert.deepEqual(tonight(hybrid).groups, []);
  assert.deepEqual(tonight(hybrid, { attending: true }), tonight(campus));
  const items = tonight(campus).groups[0].items;
  assert.deepEqual(items.flatMap(i => i.evidence).sort(), ['S20-F07', 'S20-F08', 'S20-F09', 'S20-F10']);
  for (const item of items) {
    const params = { revision: String(data.revision), clauseId: item.evidence[0] };
    const citation = (await call(history, null, { params })).data;
    assert.equal(citation.sourceDigest, kit.sourceDigest);
    assert.ok(citation.summary.includes(item.value));
  }
});

test('unregistered sources, changed anchors, unreviewed blocks and stale policy cannot publish', async () => {
  const { call, notice, policy } = await setup();
  for (const mutate of [
    n => n.clauses[0].page++, n => n.clauses[0].approved = true, n => n.sourceDigest = 'b'.repeat(64),
    n => n.clauses[0].value = 'HOLIDAY', n => n.clauses[0].grades = [7],
    n => n.clauses[0].through = '2027-01-09', n => n.clauses.splice(0, 1),
    n => n.clauses[2].audience = 'CAMPUS', n => n.clauses[2].obligation = 'OPTIONAL',
    n => n.clauses[4].direction = 'FROM_SCHOOL',
    n => n.clauses.splice(-2), n => n.document = 'unregistered', n => n.clauses[0].value = 'maybe',
  ]) {
    const n = structuredClone(notice);
    mutate(n);
    assert.equal((await call('notices', n)).data.error, 'INVALID_NOTICE');
  }
  assert.equal((await call('notices', notice)).code, 201);
  assert.equal((await call(publish, command(notice), { user: 'other' })).code, 403);
  assert.equal((await call(publish, { ...command(notice), reviewedClauses: [] })).code, 422);
  policy.version = 'next';
  assert.equal((await call(publish, command(notice))).data.error, 'STALE_POLICY');
  assert.equal((await call('status')).data.revision, 0);
});

test('school result survives an official conflict. News alone cannot decide. A withdrawn duplicate stays withdrawn', async () => {
  const { call, notice, policy, feed, orders, traffic } = await setup();
  await submit(call, notice);
  const first = async () => (await call(resolve, load('request'))).data.children[0];
  const original = await first();
  const order = { ...traffic.records[0], id: 'one', issuer: 'district', url: 'https://district.example.org/order',
    effect: 'CAMPUS_CLOSED', headline: 'School closure' };
  feed.records.push(order);
  assert.deepEqual((await first()).advice, original.advice);
  orders.records.push(order);
  policy.providers[0].effects = ['CAMPUS_OPEN'];
  assert.deepEqual((await first()).advice, original.advice);
  policy.providers[0].effects = ['CAMPUS_CLOSED'];
  const { advice, ...academic } = await first();
  const { advice: previous, ...initial } = original;
  assert.deepEqual(academic, initial);
  assert.equal(advice.status, 'CHECK_BOTH_SOURCES');
  assert.equal(advice.showTravel, false);
  assert.equal(advice.items.length, 1);
  assert.equal(advice.items[0].issuer, 'district');
  policy.providers[0].kind = 'NEWS';
  assert.equal((await first()).advice.status, 'AVAILABLE');
  policy.providers[0].kind = 'AUTHORITY';
  orders.records.push({ ...order, status: 'RETRACTED' });
  assert.deepEqual((await first()).advice, previous);
});

test('unavailable, expired, future, stale and mismatched-area signals stay unknown', async () => {
  const { call, notice, traffic: feed } = await setup();
  await submit(call, notice);
  const record = feed.records[0];
  for (const change of [
    { status: 'FAILED' }, { expiresAt: clock().toISOString().replace('.000', '') },
    { issuedAt: '2027-01-07T20:00:00Z' }, { fetchedAt: '2027-01-06T14:01:00Z', issuedAt: '2027-01-06T14:00:00Z' },
    { url: 'https://other.example.org/bridge' }, { status: 'RETRACTED' },
  ]) {
    feed.records = [{ ...record, ...change }];
    assert.equal((await call(resolve, load('request'))).data.children[0].advice.status, 'UNKNOWN');
  }
  feed.records = [record];
  feed.area = 'elsewhere';
  assert.equal((await call(resolve, load('request'))).data.children[0].advice.status, 'UNKNOWN');
});

test('new school, year and grade group, new instructions and corrections need no code changes', async () => {
  const policies = new Map();
  const store = fixtureStore(id => policies.get(id));
  const handler = createCampusHandler(store, { readPolicy: id => policies.get(id), readSignals: async () => null, clock, audit() {} });
  for (const [i, mode] of ['IN_PERSON', 'HOLIDAY'].entries()) {
    const schoolId = 'campus-' + i;
    const p = load('policy'), n = load('notice'), family = load('request');
    p.schoolId = n.schoolId = schoolId;
    p.grades = ['JUNIOR'];
    p.documents[0].blocks = [{ page: 3, anchor: 'Dates', topics: ['lessons', 'hours'], summary: 'Sample schedule' }];
    family.day = '2029-11-13';
    family.children = [{ ...family.children[0], grade: 'JUNIOR' }];
    const c = { ...n.clauses[0], schoolId, issuer: schoolId, grades: p.grades, value: mode, page: 3, anchor: 'Dates',
      from: family.day, through: family.day };
    n.clauses = [c, { ...c, id: 'event-day-gate', topic: 'hours', slot: 'GATE', value: '08:30' }];
    p.documents[0].facts = structuredClone(n.clauses);
    policies.set(schoolId, p);
    await store.seedSchool(schoolId);
    const call = api(handler, schoolId);
    await submit(call, n);
    const child = (await call(resolve, family)).data.children[0];
    assert.equal(child.action, i ? 'NO_CLASS' : 'GO_FOR_CLASS');
    assert.equal(child.hours[0].value, '08:30');
  }
});

const port = process.env.KSH_LOCAL_DDB_PORT;
test('AWS SDK and DynamoDB Local only: competing writes, lost response, correction and historical source', { skip: !port }, async t => {
  assert.match(port, /^\d{4,5}$/);
  const client = new DynamoDBClient({
    endpoint: 'http://127.0.0.1:' + port, region: 'us-east-1',
    credentials: { accessKeyId: 'local', secretAccessKey: 'local' }, maxAttempts: 1,
  });
  t.after(() => client.destroy());
  const table = 'isolated-' + randomUUID();
  await client.send(new CreateTableCommand({ TableName: table, BillingMode: 'PAY_PER_REQUEST',
    KeySchema: [{ AttributeName: 'PK', KeyType: 'HASH' }, { AttributeName: 'SK', KeyType: 'RANGE' }],
    AttributeDefinitions: ['PK', 'SK'].map(AttributeName => ({ AttributeName, AttributeType: 'S' })),
  }));
  const policy = load('policy'), n = load('notice');
  const store = createDynamoStore({ client, table });
  const document = DynamoDBDocumentClient.from(client);
  await markTable(document, table);
  await store.seedSchool(policy.schoolId);
  const altered = structuredClone(policy);
  altered.documents[0].blocks[0].summary = 'Holiday';
  await assert.rejects(activatePolicy(document, table, altered, policyDigest(policy)), { code: 'INVALID_NOTICE' });
  const activate = createPolicyAdmin(document, table);
  const setup = { config: policy, approvedDigest: inspectPolicy(policy), previousVersion: null };
  assert.deepEqual(await activate(setup), { schoolId: policy.schoolId, version: policy.version });
  assert.deepEqual(await activate(setup), { error: 'STALE_POLICY' });
  let onWrite, loseResponse = false;
  client.middlewareStack.add(next => async args => {
    if (args.input.TransactItems?.some(t => t.ConditionCheck) && onWrite) {
      const run = onWrite;
      onWrite = null;
      await run();
    }
    const result = await next(args);
    if (loseResponse && args.input.TransactItems?.some(t => t.ConditionCheck)) {
      loseResponse = false;
      throw new Error('Simulated loss after successful transaction');
    }
    return result;
  }, { step: 'initialize', name: 'testPolicyChange' });
  await document.send(new PutCommand({
    TableName: table, Item: { ...load('signals'), PK: 'PUBLIC#' + policy.schoolId, SK: load('request').day },
  }));
  await document.send(new PutCommand({
    TableName: table, Item: { ...load('traffic'), PK: 'TRAFFIC#' + policy.schoolId, SK: load('request').day },
  }));
  const log = [];
  const call = api(createAwsHandler({ client, table, clock, audit: row => log.push(row) }), policy.schoolId);
  assert.equal((await call('notices', n)).code, 201);
  const writes = await Promise.all(['alpha', 'beta'].map(key => call(publish, command(n), { key })));
  assert.deepEqual(writes.map(r => r.code).sort(), [200, 409]);
  const key = writes[0].code === 200 ? 'alpha' : 'beta';
  const first = await call(resolve, load('request'));
  assert.deepEqual(first.data, load('response'));
  assert.equal(log.at(-1).revision, (await store.readHead(policy.schoolId)).revision);
  assert.equal(log.at(-1).requestId, first.headers['x-request-id']);
  const newer = structuredClone(n);
  newer.clauses[2].obligation = 'WITHDRAWN';
  assert.equal((await call('notices', newer)).data.error, 'INVALID_NOTICE');
  const next = structuredClone(policy);
  newer.policyVersion = next.version = 'winter-b';
  next.documents[0].facts = structuredClone(newer.clauses);
  next.documents[0].blocks[1].summary = 'Models withdrawn. The school supplies display cards.';
  next.documents[0].digest = newer.sourceDigest = 'c'.repeat(64);
  assert.equal((await call('notices', n)).code, 201);
  onWrite = () => activatePolicy(document, table, next, policyDigest(next), policy.version);
  const raced = await call(publish, { ...command(n, 1), draftVersion: 2 }, { key: 'race' });
  assert.equal(raced.code, 409);
  assert.equal(raced.data.error, 'STALE_POLICY');
  assert.equal((await store.readHead(policy.schoolId)).revision, 1);
  assert.equal(await store.readRevision(policy.schoolId, 2), null);
  assert.equal((await store.readDraft(policy.schoolId, n.document)).status, 'NEEDS_REVIEW');
  const get = async (PK, SK) => (await document.send(new GetCommand({
    TableName: table, Key: { PK, SK }, ConsistentRead: true,
  }))).Item;
  assert.equal(await get('REQUEST#' + policy.schoolId + ':race', 'RECEIPT'), undefined);
  assert.deepEqual((await get('POLICY#' + policy.schoolId, 'VERSION#' + policy.version)).config, policy);
  assert.equal((await call(resolve, load('request'))).data.children[0].advice.status, 'UNKNOWN');
  assert.equal((await call('notices', newer)).code, 201);
  loseResponse = true;
  const correction = { ...command(newer, 1), draftVersion: 3 };
  const saved = await call(publish, correction, { key: 'correction' });
  assert.equal(loseResponse, false);
  assert.equal(saved.code, 200);
  assert.equal(saved.data.revision, 2);
  assert.deepEqual((await call(publish, correction, { key: 'correction' })).data, saved.data);
  assert.equal((await call(resolve, load('request'))).data.children[0].preparation.length, 3);
  assert.equal((await call(publish, command(n), { key })).data.revision, 1);
  assert.equal((await call(publish, command(n, 1), { key })).data.error, 'KEY_REUSED');
  const citation = await call(history, undefined, { params: { revision: '1', clauseId: n.clauses[2].id } });
  assert.equal(citation.data.anchor, 'Exhibition');
  assert.equal(citation.data.policyVersion, policy.version);
  assert.equal(citation.data.sourceDigest, n.sourceDigest);
  assert.equal((await store.readHead(policy.schoolId)).revision, 2);
});

test('only participating children need the model. A road warning expires before the source expiry', () => {
  const [child] = load('response').children;
  const lines = (answer, direction, now = clock()) => nightBefore(child, {
    participation: { 'Science exhibition': answer }, direction, now,
  });
  assert.deepEqual(lines(undefined).map(i => i.label), ['Confirm participation', 'Required', 'Optional']);
  assert.deepEqual(lines(false).map(i => i.label), ['Required', 'Optional']);
  assert.deepEqual(lines(true, 'TO_SCHOOL').map(i => i.label),
    ['Required', 'Required', 'Optional', 'School-provided', 'To school', 'Road advisory']);
  assert.deepEqual(lines(true, 'FROM_SCHOOL').map(i => i.label),
    ['Required', 'Required', 'Optional', 'School-provided', 'Going home']);
  assert.deepEqual(lines(false, 'TO_SCHOOL', new Date('2027-01-07T14:16:00Z')).map(i => i.label), ['Required', 'Optional', 'To school', 'Check for updates']);
});

test('conflicting instructions affect just the disputed item. Preview and read agree', async () => {
  const { call, notice, policy } = await setup();
  notice.clauses.push({ ...notice.clauses[2], id: 'event-day-other', obligation: 'OPTIONAL' });
  policy.documents[0].facts = structuredClone(notice.clauses);
  assert.equal((await call('notices', notice)).code, 201);
  const draft = await call('notices/{noticeId}');
  assert.equal(draft.data.preview.conflicts.length, 2); // one for each covered grade
  assert.equal((await call(publish, command(notice))).code, 200);
  const child = (await call(resolve, load('request'))).data.children[0];
  assert.equal(child.action, 'GO_FOR_CLASS');
  assert.deepEqual(child.preparation.map(it => it.state), ['KNOWN', 'KNOWN', 'KNOWN', 'CONFLICT']);
  assert.equal(child.preparation.find(it => it.item === 'model').evidence.length, 2);
  assert.equal(child.preparation.find(it => it.item === 'model').value, null);
});

test('a later notice wins per item even when received first, and does not change the other trip', async () => {
  const { call, notice, policy } = await setup();
  const issued = '2027-01-07';
  const source = { ...policy.documents[0], document: 'update', issued, digest: 'b'.repeat(64),
    blocks: [policy.documents[0].blocks[1]] };
  policy.documents.push(source);
  const later = { ...notice, document: source.document, issued, sourceDigest: source.digest,
    clauses: [{ ...notice.clauses[2], id: 'update-model', issued, obligation: 'OPTIONAL' }] };
  source.facts = structuredClone(later.clauses);
  await submit(call, later);
  await call('notices', notice);
  assert.equal((await call(publish, command(notice, 1), { key: 'old' })).code, 200);
  const child = (await call(resolve, load('request'))).data.children[0];
  assert.equal(child.preparation.find(it => it.item === 'model').obligation, 'OPTIONAL');
  assert.deepEqual(child.preparation.find(it => it.item === 'model').evidence, ['update-model']);
  assert.equal(child.journey.length, 2);
});

test('both original arrival orders reproduce all v1 family facts through the new registry', async () => {
  const family = load('../requests/family');
  const evidence = load('../evidence');
  for (const order of [['S18', 'S20'], ['S20', 'S18']]) {
    const store = fixtureStore(() => policy);
    const policy = { ...load('policy'), schoolId: 'sanskriti', grades: Array.from({ length: 12 }, (_, i) => i + 1),
      examKinds: ['UNIT'], documents: [], providers: [] };
    await store.seedSchool(policy.schoolId);
    const call = api(createCampusHandler(store, { readPolicy: async () => policy, clock, audit() {} }), policy.schoolId);
    for (const [index, document] of order.entries()) {
      const n = load('../notices/' + document);
      const blocks = [];
      for (const { page, anchor, topic, id } of n.clauses) {
        let block = blocks.find(b => b.page === page && b.anchor === anchor);
        if (!block) {
          block = { page, anchor, topics: [], summary: '' };
          blocks.push(block);
        }
        block.topics.push(topic);
        block.summary = (block.summary + ' ' + evidence[id].summary).trim();
      }
      n.policyVersion = policy.version;
      n.sourceDigest = document === 'S18' ? '1'.repeat(64) : '2'.repeat(64); // Synthetic fixture fingerprints
      policy.documents.push({ document, facts: structuredClone(n.clauses), series: n.clauses[0].series, digest: n.sourceDigest,
        url: n.sourceUrl, issued: n.issued, blocks });
      assert.equal((await call('notices', n)).code, 201);
      assert.equal((await call(publish, command(n, index), { key: document, id: document })).code, 200);
      const result = (await call(resolve, family)).data;
      if (index === 0 && document === 'S18') assert.deepEqual(result.children.map(c => c.action), ['HYBRID', 'HYBRID']);
      if (index === 1) {
        const children = result.children.map(({ preparation, journey, hours, advice, ...child }) => child);
        assert.deepEqual({ ...result, children }, load('../responses/after'));
      }
    }
  }
});

test('the verified desk is mandatory, the advisory must overlap the local day and retractions win', async () => {
  const { call, notice, feed, traffic } = await setup();
  await submit(call, notice);
  const read = async () => (await call(resolve, load('request'))).data;
  const [record] = traffic.records;
  feed.records = [record]; // Even an identical copy in the news partition cannot supply a road warning.
  for (const changes of [
    { verifiedAt: undefined }, { verifiedAt: record.issuedAt }, { verifiedAt: '2027-01-07T14:06:00Z' },
    { road: '' }, { reference: ' ' }, { direction: 'ANY' }, { day: '2027-01-07' },
    { startsAt: '2027-01-07T15:00:00Z', expiresAt: '2027-01-07T18:30:00Z' },
    { startsAt: '2027-01-08T18:30:00Z', expiresAt: '2027-01-09T00:00:00Z' },
    { url: 'https://roads.example.org@untrusted.example.org/bridge' },
  ]) {
    traffic.records = [{ ...record, ...changes }];
    assert.deepEqual(await read(), load('response-unavailable'));
  }
  traffic.records = [record, { ...record, status: 'RETRACTED', grades: undefined }];
  assert.deepEqual(await read(), load('response-unavailable'));
  traffic.records = [{ ...record, day: '2027-01-07' }, record];
  assert.deepEqual(await read(), load('response'));
});

test('disagreeing authorities and failed readers leave the reviewed family intact', async () => {
  const { call, notice, orders: feed, policy, store } = await setup();
  await submit(call, notice);
  const read = async () => (await call(resolve, load('request'))).data;
  Object.assign(feed, load('order'));
  assert.deepEqual(await read(), load('response-conflict'));
  policy.providers.push({ ...policy.providers[0], issuer: 'state', origin: 'https://state.example.org' });
  feed.records.push({ ...feed.records[0], issuer: 'state', effect: 'CAMPUS_OPEN',
    headline: 'Campuses open', url: 'https://state.example.org/order' });
  const [child, sibling] = (await read()).children;
  assert.equal(child.advice.status, 'CHECK_BOTH_SOURCES');
  assert.equal(child.advice.items.length, 2);
  assert.equal(child.action, 'GO_FOR_CLASS');
  assert.equal(sibling.advice.status, 'UNKNOWN');
  assert.equal(sibling.action, 'ONLINE');
  assert.equal(nightBefore(child, { direction: 'TO_SCHOOL' })[0].label, 'Check both sources');
  assert.equal(nightBefore(child, { direction: 'TO_SCHOOL' }).some(i => i.label === 'To school'), false);
  const unavailable = async () => { throw new Error('offline'); };
  const offline = api(createCampusHandler(store, { readPolicy: () => load('policy'), clock, audit() {},
    readSignals: unavailable, readOrders: unavailable, readTraffic: unavailable }), policy.schoolId);
  assert.deepEqual((await offline(resolve, load('request'))).data, load('response-unavailable'));
});

test('participation and campus attendance are private, affirmative and per child', () => {
  const [child, sibling] = load('response').children;
  const opts = { participation: { 'Science exhibition': true } };
  const kit = tonight(child, opts);
  assert.deepEqual(kit.groups.flatMap(g => g.items.map(i => [i.item, i.checkable, i.participantOnly])), [
    ['uniform', true, false], ['model', true, true], ['snack', true, false], ['cards', false, true],
  ]);
  assert.equal(tonight(child).confirm.length, 1);
  assert.deepEqual(tonight(sibling, opts).groups, []);
  assert.deepEqual(tonight(child, { ...opts, stale: true }).groups, []);
  const hybrid = { ...child, action: 'HYBRID' };
  assert.equal(tonight(hybrid, { ...opts, attending: 'NO' }).status, 'CHECK_ATTENDANCE');
  assert.deepEqual(tonight(hybrid, { ...opts, attending: true }), kit);
});

test('public v2 fails closed if the store lacks atomic policy checks', async () => {
  const store = createMemoryStore();
  const p = load('policy'), n = load('notice');
  await store.seedSchool(p.schoolId);
  const call = api(createCampusHandler(store, { readPolicy: () => p, audit() {} }), p.schoolId);
  assert.equal((await call('notices', n)).code, 201);
  assert.equal((await call(publish, command(n))).code, 503);
  assert.equal((await store.readHead(p.schoolId)).revision, 0);
});

test('trusted registry materialises 100 decisions across 25 new schools and rejects altered facts', async () => {
  const active = new Map();
  const store = fixtureStore(id => active.get(id));
  const handler = createCampusHandler(store, { readPolicy: id => active.get(id), clock, audit() {} });
  const cases = [
    ['ONLINE', 'ONLINE'], ['HOLIDAY', 'NO_CLASS'], ['HYBRID', 'HYBRID'], ['IN_PERSON', 'GO_FOR_CLASS'],
  ];
  for (let i = 0; i < 25; i++) {
    const schoolId = 'campus-' + i, grade = 'group-' + i, examKind = 'quiz-' + i;
    const day = (2031 + i) + '-02-10';
    const family = { day, children: [{ ref: 'child', grade, lessonScheduled: 'YES',
      exam: { kind: examKind, scheduled: 'NO', originalDate: day } }] };
    const policy = { ...load('policy'), schoolId, grades: [grade], examKinds: [examKind], providers: [], documents: [] };
    const call = api(handler, schoolId);
    await store.seedSchool(schoolId);
    for (let j = 0; j < cases.length; j++) {
      const [value, expected] = cases[(i + j) % cases.length];
      const document = 'doc-' + i + '-' + j, issued = (2031 + i) + '-02-0' + (j + 1);
      const fact = { id: document + '-mode', grade, value };
      const clause = { id: fact.id, schoolId, issuer: schoolId, grades: [grade], issued, topic: 'lessons',
        from: day, through: day, value, series: 'reports', page: 1, anchor: 'Programme' };
      policy.version = 'version-' + j;
      policy.documents.push({ document, digest: policyDigest(fact), issued, series: clause.series,
        url: 'https://school.example.org/' + document, facts: [clause],
        blocks: [{ page: 1, anchor: clause.anchor, summary: grade + ' ' + value, topics: ['lessons'] }] });
      inspectPolicy(policy);
      active.set(schoolId, structuredClone(policy));
      const n = reviewedNotice(policy, document);
      const changed = structuredClone(n);
      changed.clauses[0].value = cases[(i + j + 1) % cases.length][0];
      assert.equal((await call('notices', changed)).data.error, 'INVALID_NOTICE');
      assert.equal((await call('notices', n)).code, 201);
      const published = await call(publish, command(n, j), { key: 'key-' + j, id: document });
      assert.equal(published.data.revision, j + 1);
      const reply = await call(resolve, family);
      assert.equal(reply.data.children[0].action, expected);
    }
  }
});

async function districtSetup() {
  const state = await setup();
  const { policy, orders, notice } = state;
  Object.assign(orders, load('district'));
  policy.version = notice.policyVersion = orders.policyVersion;
  policy.institutionType = 'PRIVATE';
  policy.providers[0].effects = ['VACATION', 'REMEDIAL_CONTINUES', 'STOP_IN_PERSON',
    'REQUIRE_ONLINE', 'IN_PERSON', 'REQUIRE_HYBRID'];
  return state;
}

test('district-only coverage keeps the empty school revision and separates remedial exceptions', async () => {
  const { call, orders, policy } = await districtSetup();
  const body = load('request');
  body.children[1].grade = 8;
  const { code, data } = await call(resolve, body);
  assert.equal(code, 200);
  assert.equal(data.revision, 0);
  assert.equal(data.asOf, null);
  assert.deepEqual(data.children.map(c => [c.action, c.advice.authorityAction, c.advice.showTravel]),
    [['CHECK_SCHOOL', 'NO_CLASS', false], ['CHECK_SCHOOL', 'CHECK_TIMETABLE', false]]);
  assert.deepEqual(data.children.map(c => c.advice.items.map(i => i.id)), [['winter-break'], ['remedial']]);
  body.children.pop();
  const [record] = orders.records;
  for (const edit of [{ area: 'other' }, { institutionTypes: ['OTHER'] }, { grades: [8] },
    { excludedGrades: [7] }, { from: '2027-01-09' }, { through: '2027-01-07' }, { from: '2026-02-29' },
    { expiresAt: '2027-01-07T14:05:00Z' }, { effects: ['UNKNOWN'] }, { status: 'RETRACTED' },
    { effects: ['REQUIRE_ONLINE'], qualifier: 'ONLINE_WHERE_FEASIBLE' }]) {
    orders.records = [{ ...record, ...edit }];
    const r = await call(resolve, body);
    assert.deepEqual([r.code, r.data.error], [422, 'UNSUPPORTED_DAY'], JSON.stringify(edit));
  }
  orders.records = [record, { ...record, grades: [8] }];
  assert.equal((await call(resolve, body)).code, 422);
  orders.records = [record];
  delete policy.institutionType;
  assert.equal((await call(resolve, body)).code, 422);
});

test('a cited break exception is separate from the remedial timetable and never opens school', async () => {
  const { call, orders, policy } = await districtSetup();
  policy.providers[0].effects.push('BREAK_EXEMPT');
  const body = load('request');
  body.children[1].grade = 8;
  const [vacation, remedial] = orders.records;
  const exemption = { ...remedial, id: 'exception', effects: ['BREAK_EXEMPT'], sourceType: 'PRESS_RELEASE',
    headline: 'The break excludes grade VIII.' };
  orders.records.push(exemption);
  const read = async () => (await call(resolve, body)).data.children;
  const [younger, older] = await read();
  assert.deepEqual(nightBefore(younger), []);
  assert.deepEqual([older.action, older.advice.authorityAction, older.advice.showTravel],
    ['CHECK_SCHOOL', 'CHECK_TIMETABLE', false]);
  assert.deepEqual(nightBefore(older), [{ label: 'Break exception',
    text: 'This break excludes your class. Check the timetable.', source: exemption.url,
    issuer: exemption.issuer, sourceType: 'PRESS_RELEASE', orderId: 'exception' }]);
  orders.records = [exemption];
  assert.equal((await read())[1].advice.authorityAction, 'CHECK_SCHOOL');
  orders.records.push({ ...vacation, excludedGrades: [] });
  const conflict = (await read())[1];
  assert.equal(conflict.advice.status, 'CHECK_BOTH_SOURCES');
  assert.deepEqual(nightBefore(conflict).map(line => line.label), ['Check both sources']);
});

test('official modes retain source detail, compatible effects agree and opposing instructions stop travel', async () => {
  const { call, orders, notice } = await districtSetup();
  const [r] = orders.records;
  const read = async () => (await call(resolve, load('request'))).data.children[0];
  r.effects = ['STOP_IN_PERSON', 'REQUIRE_ONLINE'];
  assert.equal((await read()).advice.authorityAction, 'ONLINE');
  await submit(call, notice);
  const child = await read();
  assert.equal(child.action, 'GO_FOR_CLASS');
  assert.equal(child.advice.status, 'CHECK_BOTH_SOURCES');
  assert.equal(child.advice.showTravel, false);
  assert.deepEqual(child.advice.items[0].effects, r.effects);
  assert.equal(child.advice.authorityAction, 'ONLINE');
  assert.deepEqual(tonight(child).groups, []);
  r.effects = ['IN_PERSON'];
  assert.equal((await read()).advice.showTravel, true);
  r.effects = ['REQUIRE_HYBRID'];
  r.qualifier = 'ONLINE_WHERE_FEASIBLE';
  assert.equal((await read()).advice.items[0].qualifier, r.qualifier);
  orders.records.push({ ...r, id: 'second', effects: ['IN_PERSON'], qualifier: undefined });
  assert.equal((await read()).advice.authorityAction, 'CHECK_BOTH_SOURCES');
});

function registerFacts(policy, notice, facts) {
  const doc = policy.documents[0];
  notice.clauses = facts;
  doc.facts = structuredClone(facts);
  doc.blocks = [{ page: 1, anchor: 'Lessons', topics: [...new Set(facts.map(f => f.topic))], summary: 'Fixture' }];
}

test('undated calendar has day-only coverage and boarding stays on the device', async () => {
  const { call, notice, policy } = await setup();
  notice.issued = policy.documents[0].issued = null;
  const c = { ...notice.clauses[0], issued: null };
  const event = { ...c, topic: 'event', value: 'HOSTEL_RETURN', audience: 'BOARDERS' };
  registerFacts(policy, notice, [{ ...event, through: '2027-01-09' }]);
  assert.equal((await call('notices', notice)).data.error, 'INVALID_NOTICE');
  registerFacts(policy, notice, [event, { ...c, id: 'event-day-open', from: '2027-01-09', through: '2027-01-09' }]);
  await submit(call, notice);
  const body = load('request');
  const { children: [child, sibling], asOf } = (await call(resolve, body)).data;
  assert.equal(asOf, null);
  assert.equal(child.action, 'CHECK_SCHOOL');
  assert.deepEqual(nightBefore(child, { boarding: 'BOARDER' }), [
    { label: 'Hostel return', text: body.day, evidence: [event.id] },
  ]);
  assert.deepEqual(nightBefore(child, { boarding: 'DAY' }), []);
  assert.equal(nightBefore(child)[0].label, 'Confirm boarding status');
  assert.deepEqual(nightBefore(sibling, { boarding: 'BOARDER' }), []);
  assert.equal((await call(resolve, { ...body, boarding: 'BOARDER' })).code, 422);
  assert.equal((await call(resolve, { ...body, day: '2027-01-09' })).data.children[0].action, 'GO_FOR_CLASS');
  assert.equal((await call(resolve, { ...body, day: '2027-01-10' })).code, 422);
});

test('hours obey reviewed weekdays and period. A request and conditional uniform cannot establish attendance', async () => {
  const { call, notice, policy } = await setup();
  const base = { ...notice.clauses[0], through: '2027-01-10', weekdays: [1, 2, 3, 4, 5] };
  const report = { ...base, topic: 'hours', slot: 'REPORT', value: '08:25', force: 'REQUEST', audience: 'FAMILY_DROP_OFF' };
  const gate = { ...report, id: 'event-day-gate', slot: 'GATE', value: '08:30', force: 'STATED', audience: 'CAMPUS' };
  const uniform = { ...base, id: 'event-day-kit', topic: 'preparation', item: 'uniform', activity: 'School day',
    value: 'Winter uniform', obligation: 'REQUIRED', audience: 'CAMPUS' };
  registerFacts(policy, notice, [report]);
  assert.equal((await call('notices', notice)).data.error, 'INVALID_NOTICE');
  policy.documents[0].academicPeriod = { from: '2026-09-01', through: '2027-03-31' };
  for (const edit of [{ weekdays: [0] }, { through: '2027-04-01' }, { force: 'URGENT' }]) {
    registerFacts(policy, notice, [{ ...report, ...edit }]);
    assert.equal((await call('notices', notice)).data.error, 'INVALID_NOTICE');
  }
  registerFacts(policy, notice, [report, gate, uniform, { ...gate, id: 'event-day-end', slot: 'END',
    weekdays: [6], value: '12:30' }]);
  await submit(call, notice);
  const read = day => call(resolve, { ...load('request'), day });
  const child = (await read(base.from)).data.children[0];
  assert.equal(child.action, 'CHECK_SCHOOL');
  assert.deepEqual(child.hours.map(h => [h.value, h.force, h.audience]),
    [['08:30', 'STATED', 'CAMPUS'], ['08:25', 'REQUEST', 'FAMILY_DROP_OFF']]);
  assert.deepEqual(tonight(child).groups, []);
  assert.deepEqual(nightBefore(child), [
    { label: 'If attending campus', text: 'Required • Winter uniform', evidence: [uniform.id] },
  ]);
  assert.deepEqual((await read('2027-01-09')).data.children[0].hours.map(h => h.value), ['12:30']);
  assert.equal((await read('2027-01-10')).code, 422);
  assert.equal((await read('2028-01-07')).code, 422);
});

test('a bus schedule follows revised hours without establishing a trip, pickup time or attendance', async () => {
  const { call, notice, policy } = await setup();
  const bus = { ...notice.clauses[0], id: 'event-day-bus', topic: 'transport', value: 'FOLLOWS_NEW_HOURS' };
  registerFacts(policy, notice, [bus]);
  await submit(call, notice);
  const [child, sibling] = (await call(resolve, load('request'))).data.children;
  assert.deepEqual([child.action, child.pickupTime, child.journey, child.advice.showTravel],
    ['CHECK_SCHOOL', null, [], false]);
  assert.deepEqual(nightBefore(child), [{ label: 'Bus schedule',
    text: 'Buses follow the revised school hours. Stop times are unknown.', evidence: [bus.id] }]);
  assert.deepEqual(nightBefore(sibling), []);
  assert.deepEqual(nightBefore({ ...child, action: 'NO_CLASS' }), []);
  assert.deepEqual(nightBefore({ ...child, transport: { ...child.transport, evidence: [] } }), []);
  assert.deepEqual(nightBefore({ ...child, advice: { ...child.advice, status: 'CHECK_BOTH_SOURCES' } })
    .map(l => l.label), ['Check both sources']);
});

test('lesson end and family pickup are independent. Only a change of force for the same audience conflicts', async () => {
  const { call, notice, policy } = await setup();
  const lesson = { ...notice.clauses[0], topic: 'hours', slot: 'END', value: '15:00', force: 'STATED', audience: 'CAMPUS' };
  const pickup = { ...lesson, id: 'event-day-pickup', force: 'RULE', audience: 'FAMILY_PICK_UP' };
  registerFacts(policy, notice, [lesson, pickup, { ...pickup, id: 'event-day-alt', force: 'REQUEST' }]);
  assert.equal((await call('notices', notice)).code, 201);
  const draft = await call('notices/{noticeId}');
  assert.equal(draft.data.preview.conflicts.length, 2);
  assert.equal((await call(publish, command(notice))).code, 200);
  const { hours } = (await call(resolve, load('request'))).data.children[0];
  assert.equal(hours.length, 2);
  assert.equal(hours.find(h => h.audience === 'CAMPUS').value, '15:00');
  assert.deepEqual(hours.find(h => h.state === 'CONFLICT').evidence, ['event-day-alt', 'event-day-pickup']);
});

test('later remote lessons invalidate only applicable old hours in either arrival order and retain history', async () => {
  for (const reverse of [false, true]) {
    const { call, policy, notice } = await setup();
    const base = notice.clauses[0];
    const drop = { ...base, id: 'event-day-drop', topic: 'hours', slot: 'REPORT',
      audience: 'FAMILY_DROP_OFF', force: 'RULE', value: '09:00' };
    const start = { ...base, id: 'event-day-start', topic: 'hours', slot: 'START', value: '09:15' };
    registerFacts(policy, notice, [base, drop, start]);
    const issued = '2027-01-06';
    const online = { ...base, id: 'correction-remote', grades: [7], issued, value: 'ONLINE' };
    const revised = { ...start, id: 'correction-time', grades: [7], issued, value: '10:00' };
    const correction = { ...policy.documents[0], document: 'correction', digest: 'c'.repeat(64),
      issued, facts: [online, revised] };
    policy.documents.push(correction);
    const docs = [notice, reviewedNotice(policy, 'correction')];
    if (reverse) docs.reverse();
    await submit(call, docs[0]);
    assert.equal((await call('notices', docs[1])).code, 201);
    assert.equal((await call(publish, command(docs[1], 1), { key: 'second', id: docs[1].document })).code, 200);
    const request = load('request');
    request.children[1].grade = 8;
    const { revision, children: [first, second] } = (await call(resolve, request)).data;
    assert.equal(revision, 2);
    assert.deepEqual([first.action, first.hours.map(h => h.value)], ['ONLINE', ['10:00']]);
    assert.deepEqual([second.action, second.hours.map(h => h.value)], ['GO_FOR_CLASS', ['09:00', '09:15']]);
    const params = { revision: reverse ? '2' : '1', clauseId: drop.id };
    assert.equal((await call(history, undefined, { params })).data.clauseId, drop.id);
  }
});

test('pending routine spans its reviewed interval and yields to dated lessons per grade', async () => {
  const { call, policy, notice } = await setup();
  const base = notice.clauses[0];
  const pending = { ...base, topic: 'event', value: 'ROUTINE_PENDING', audience: 'CAMPUS', through: '2027-01-10' };
  registerFacts(policy, notice, [pending]);
  await submit(call, notice);
  const request = load('request');
  request.day = '2027-01-09';
  request.children[1].grade = 8;
  const read = async () => (await call(resolve, request)).data.children;
  assert.deepEqual((await read()).map(c => c.events[0].value), ['ROUTINE_PENDING', 'ROUTINE_PENDING']);
  const issued = '2027-01-07';
  const lesson = { ...base, id: 'update-online', value: 'ONLINE', issued, grades: [7], from: request.day, through: request.day };
  policy.documents.push({ ...policy.documents[0], document: 'update', issued, digest: 'b'.repeat(64),
    blocks: [{ page: 1, anchor: 'Lessons', topics: ['lessons'], summary: 'Updated lessons' }], facts: [lesson] });
  const update = reviewedNotice(policy, 'update');
  assert.equal((await call('notices', update)).code, 201);
  assert.equal((await call(publish, command(update, 1), { key: 'new', id: 'update' })).code, 200);
  const [online, waiting] = await read();
  assert.equal(online.events, undefined);
  assert.equal(online.action, 'ONLINE');
  assert.equal(waiting.events[0].value, 'ROUTINE_PENDING');
  assert.equal((await call(resolve, { ...request, day: '2027-01-11' })).code, 422);
});

test('an explicit replacement is scoped to grade, issuer, issue time and authority', async () => {
  const { call, orders, policy } = await districtSetup();
  const [old] = orders.records;
  delete old.through;
  Object.assign(old, { openEnded: true, excludedGrades: [], sourceType: 'SIGNED_ORDER', effects: ['REQUIRE_ONLINE'] });
  const next = { ...old, id: 'new', supersedes: [old.id], grades: [7],
    issuedAt: '2027-01-06T15:00:00Z', effects: ['REQUIRE_HYBRID'] };
  orders.records = [next, old];
  const body = load('request');
  body.children[1].grade = 8;
  const read = async () => (await call(resolve, body)).data.children.map(c => c.advice);
  for (const order of [[old, next], [next, old]]) {
    orders.records = order;
    const [a, b] = await read();
    assert.deepEqual([a.authorityAction, b.authorityAction], ['HYBRID', 'ONLINE']);
    assert.deepEqual(a.items.map(i => i.id), [next.id]);
    assert.equal(b.items[0].openEnded, true);
    assert.equal(Object.hasOwn(b.items[0], 'through'), false);
  }
  for (const change of [{ supersedes: undefined }, { issuedAt: old.issuedAt }, { sourceType: 'PRESS_RELEASE' }]) {
    orders.records = [old, { ...next, ...change }];
    assert.equal((await read())[0].authorityAction, 'CHECK_BOTH_SOURCES');
  }
  policy.providers.push({ ...policy.providers[0], issuer: 'other' });
  orders.records = [old, { ...next, issuer: 'other' }];
  assert.equal((await read())[0].authorityAction, 'CHECK_BOTH_SOURCES');
  orders.records = [{ ...old, expiresAt: '2027-01-07T14:05:00Z' }];
  assert.equal((await call(resolve, body)).code, 422);
});

test('an order reader failure is distinct from no coverage without exposing exceptions', async () => {
  const { call, policy, store, notice, orders } = await setup();
  orders.checkedAt = load('order').checkedAt; // an empty read counts only with a recent check
  const request = load('request');
  const offline = api(createCampusHandler(store, { readPolicy: () => policy, clock, audit() {},
    readOrders: () => { throw new Error('private synthetic message'); } }), policy.schoolId);
  assert.deepEqual((await call(resolve, request)).data, { error: 'UNSUPPORTED_DAY' });
  const failure = await offline(resolve, request);
  assert.equal(failure.code, 422);
  assert.deepEqual(failure.data, { error: 'UNSUPPORTED_DAY', orderCheck: 'UNAVAILABLE' });
  await submit(call, notice);
  const child = (await offline(resolve, request)).data.children[0];
  assert.equal(child.action, 'GO_FOR_CLASS');
  assert.ok(child.advice.unavailable.includes('district'));
});

test('a stale or mismatched order read differs from a successful read with no relevant order', async () => {
  const { call, orders } = await districtSetup();
  const request = load('request');
  const [base] = orders.records;
  const original = structuredClone(orders);
  for (const edit of [
    { day: '2027-01-09' }, { area: 'different' }, { policyVersion: 'old' },
    { records: [{ ...base, fetchedAt: '2027-01-07T13:05:00Z' }] },
    { records: [{ ...base, expiresAt: '2027-01-07T14:05:00Z' }] },
  ]) {
    Object.assign(orders, original, edit);
    const result = await call(resolve, request);
    assert.equal(result.code, 422);
    assert.deepEqual(result.data, { error: 'UNSUPPORTED_DAY', orderCheck: 'UNAVAILABLE' });
  }
  for (const records of [[], [{ ...base, status: 'WITHDRAWN' }], [{ ...base, grades: [8] }]]) {
    Object.assign(orders, original, { records });
    assert.deepEqual((await call(resolve, request)).data, { error: 'UNSUPPORTED_DAY' });
  }
});

test('ending a replacement cannot revive the old order or affect another grade', async () => {
  const { call, orders } = await districtSetup();
  const old = { ...orders.records[0], excludedGrades: [], effects: ['REQUIRE_ONLINE'] };
  const newer = { ...old, grades: [7], id: 'new', supersedes: [old.id],
    issuedAt: '2027-01-05T12:00:00Z', effects: ['REQUIRE_HYBRID'] };
  const request = load('request');
  request.children[1].grade = 8;
  const read = async records => {
    orders.records = records;
    return (await call(resolve, request)).data.children.map(c => c.advice);
  };
  for (const change of [{ status: 'WITHDRAWN' }, { status: 'RETRACTED' },
    { expiresAt: '2027-01-07T14:05:00Z' }, { fetchedAt: '2027-01-07T12:00:00Z' }]) {
    const retired = { ...newer, ...change };
    for (const records of [[old, retired], [retired, old]]) {
      const [affected, sibling] = await read(records);
      assert.deepEqual([affected.authorityAction, affected.showTravel, affected.items], ['CHECK_SCHOOL', false, []]);
      assert.equal(sibling.authorityAction, 'ONLINE');
    }
    const later = { ...newer, id: 'third', supersedes: [newer.id], issuedAt: '2027-01-06T12:00:00Z' };
    assert.equal((await read([later, retired, old]))[0].authorityAction, 'HYBRID');
  }
  const press = { ...newer, sourceType: 'PRESS_RELEASE' };
  assert.equal((await read([old, press]))[0].authorityAction, 'CHECK_BOTH_SOURCES');
  assert.equal((await read([old, { ...press, status: 'WITHDRAWN' }]))[0].authorityAction, 'ONLINE');
  assert.equal((await read([old, { ...newer, status: 'WITHDRAWN', url: 'https://elsewhere.example' }]))[0].authorityAction, 'ONLINE');
});

test('an extended holiday prompts confirmation of hostel return and session dates, with both sources', async () => {
  const { call, policy, notice } = await setup();
  const base = notice.clauses[0];
  notice.issued = policy.documents[0].issued = null;
  const event = { ...base, topic: 'event', issued: null, value: 'HOSTEL_RETURN', audience: 'BOARDERS' };
  const session = { ...event, id: 'event-day-session', value: 'SESSION_START', audience: 'CAMPUS' };
  registerFacts(policy, notice, [event, session]);
  await submit(call, notice);
  const issued = '2027-01-07';
  const extended = { ...base, grades: [7], issued, id: 'extension-break', value: 'HOLIDAY' };
  policy.documents.push({ ...policy.documents[0], document: 'extension', issued, digest: 'b'.repeat(64),
    blocks: [{ page: 1, anchor: 'Lessons', topics: ['lessons'], summary: 'Extended holiday' }], facts: [extended] });
  const update = reviewedNotice(policy, 'extension');
  assert.equal((await call('notices', update)).code, 201);
  assert.equal((await call(publish, command(update, 1), { key: 'extend', id: 'extension' })).code, 200);
  const request = load('request');
  request.children[1].grade = 8;
  const [affected, sibling] = (await call(resolve, request)).data.children;
  assert.equal(affected.action, 'NO_CLASS');
  assert.ok(affected.events.every(e => e.state === 'CHECK_SCHOOL' && !e.day));
  const lines = nightBefore(affected, { boarding: 'BOARDER' });
  assert.equal(lines.length, 2);
  assert.ok(lines.every(l => l.label === 'Check with school' && l.evidence.includes(extended.id)));
  assert.equal(nightBefore(affected, { boarding: 'DAY' }).length, 1);
  assert.ok(nightBefore(sibling, { boarding: 'BOARDER' }).every(l => l.text === request.day));
});
