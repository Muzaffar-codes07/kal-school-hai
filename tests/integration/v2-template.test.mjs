// The v2 stack on paper: its own table, one role per job, and roles that fit what the code really does.
// This reads the template. Whether AWS enforces it is checked on a test stack, by a person.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import { initV2 } from '../../infra/init-v2.mjs';
import { accesses, fakeTable } from '../../src/api/fake-table.mjs';
import { createPolicyAdmin } from '../../src/api/policy-admin.mjs';
import { inspectPolicy } from '../../src/api/registry.mjs';
import { createAwsHandler } from '../../src/api/v2.mjs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const load = name => JSON.parse(read('contracts/v2/' + name + '.json'));
const { Resources, Parameters } = JSON.parse(read('infra/v2-template.json'));
const ofType = type => Object.entries(Resources).filter(([, r]) => r.Type === type);
const statements = name => {
  const { Policies } = Resources[name].Properties;
  return Policies.flatMap(p => (p.PolicyDocument ?? p).Statement);
};

// IAM's own rule for these policies: allowed only if a statement names the action and its key pattern fits.
const fits = (pattern, key) => (pattern.endsWith('*') ? key.startsWith(pattern.slice(0, -1)) : key === pattern);
const allows = (name, action, key) => statements(name).some(s => s.Effect === 'Allow' && s.Action.includes('dynamodb:' + action)
  && s.Condition['ForAllValues:StringLike']['dynamodb:LeadingKeys'].some(p => fits(p, key)));

const PARTITIONS = ['POLICY#x', 'SCHOOL#x', 'REQUEST#x:k', 'ORDER#x', 'TRAFFIC#x', 'PUBLIC#x', 'TABLE#GENERATION'];
const ACTIONS = ['GetItem', 'PutItem', 'UpdateItem', 'ConditionCheckItem', 'DeleteItem', 'Query', 'Scan', 'BatchGetItem', 'BatchWriteItem'];
const granted = name => ACTIONS.flatMap(a => PARTITIONS.filter(p => allows(name, a, p)).map(p => a + ' ' + p.split('#')[0]));

test('v2 has one table of its own, and nothing points at the replay', () => {
  assert.deepEqual(ofType('AWS::DynamoDB::Table').map(([name]) => name), ['Table']);
  for (const name of ['ApiFunction', 'PolicyAdminFunction']) {
    assert.deepEqual(Resources[name].Properties.Environment.Variables, { KSH_V2_TABLE: { Ref: 'Table' } });
  }
  assert.ok(!/TABLE_NAME|ImportValue|arn:aws/.test(JSON.stringify(Resources)));
  assert.ok(Object.keys(Parameters).every(p => !/table/i.test(p)), 'a table name is never typed in by hand');
  assert.ok(!read('infra/template.yaml').includes('v2'), 'the replay stack stays as it is');
});

test('every table permission names its partitions and fails without a key', () => {
  const names = ['ApiFunction', 'PolicyAdminFunction', 'OrderWriterRole', 'TrafficWriterRole', 'PublicWriterRole'];
  for (const name of names) {
    for (const s of statements(name)) {
      assert.deepEqual(s.Resource, { 'Fn::GetAtt': ['Table', 'Arn'] });
      assert.ok(s.Action.every(a => /^dynamodb:[A-Z]\w+$/.test(a)), s.Sid);
      // Without this, ForAllValues is also true for a request that carries no key at all.
      assert.equal(s.Condition.Null['dynamodb:LeadingKeys'], 'false');
      assert.ok(s.Condition['ForAllValues:StringLike']['dynamodb:LeadingKeys'].every(p => /^[A-Z]+#/.test(p)), s.Sid);
    }
  }
});

test('each role can do its own job and no other', () => {
  assert.deepEqual(granted('PolicyAdminFunction'), ['PutItem POLICY', 'ConditionCheckItem TABLE']);
  assert.deepEqual(granted('OrderWriterRole'), ['PutItem ORDER']);
  assert.deepEqual(granted('TrafficWriterRole'), ['PutItem TRAFFIC']);
  assert.deepEqual(granted('PublicWriterRole'), ['PutItem PUBLIC']);
  assert.deepEqual(granted('ApiFunction'), [
    ...['POLICY', 'SCHOOL', 'REQUEST', 'ORDER', 'TRAFFIC', 'PUBLIC', 'TABLE'].map(p => 'GetItem ' + p),
    'PutItem SCHOOL', 'PutItem REQUEST', 'UpdateItem SCHOOL', 'ConditionCheckItem POLICY', 'ConditionCheckItem TABLE']);
  const trusted = ['Order', 'Traffic', 'Public'].map(n => Resources[n + 'WriterRole'].Properties.AssumeRolePolicyDocument.Statement);
  assert.deepEqual(trusted.map(([s]) => s.Principal.AWS.Ref), ['OrderWriterArn', 'TrafficWriterArn', 'PublicWriterArn']);
});

test('only the private assistant can call Bedrock, and it has no table', () => {
  for (const [name] of Object.entries(Resources).filter(([, r]) => r.Properties?.Policies)) {
    const bedrock = JSON.stringify(statements(name)).includes('bedrock:');
    assert.equal(bedrock, name === 'NoticeAssistantFunction', name);
  }
  assert.deepEqual(statements('NoticeAssistantFunction').map(s => [s.Action, s.Resource]), [[['bedrock:InvokeModel'], { Ref: 'ReviewModelArn' }]]);
  assert.ok(!JSON.stringify(Resources.NoticeAssistantFunction).includes('TABLE'));
});

test('the API is the only public function, and reviewer routes need an AWS signature', () => {
  for (const [name, { Properties: p }] of ofType('AWS::Serverless::Function')) {
    assert.equal(Boolean(p.Events), name === 'ApiFunction', name);
    assert.equal(p.FunctionUrlConfig, undefined);
  }
  assert.deepEqual(ofType('AWS::Lambda::Permission'), []);
  assert.deepEqual(ofType('AWS::Lambda::Url'), []);
  assert.equal(Resources.Api.Properties.Auth.EnableIamAuthorizer, true);
  const routes = Object.values(Resources.ApiFunction.Properties.Events).map(({ Properties: e }) =>
    `${e.Method} ${e.Path.replace('/v2/schools/{schoolId}', '')}${e.Auth ? ' ' + e.Auth.Authorizer : ''}`);
  assert.deepEqual(routes, ['GET /status', 'POST /plans/resolve', 'GET /revisions/{revision}/evidence/{clauseId}',
    'POST /notices AWS_IAM', 'GET /notices/{noticeId} AWS_IAM', 'POST /notices/{noticeId}/publish AWS_IAM']);
});

test('the roles cover every call the code makes, and grant nothing it does not use', async () => {
  const fake = fakeTable(), db = DynamoDBDocumentClient.from(fake.client), table = 'isolated';
  const policy = load('policy'), notice = load('notice'), { schoolId } = policy;
  policy.providers.push({ issuer: 'news', kind: 'NEWS', origin: 'https://news.example.org', maxAgeSeconds: 3600 });
  await initV2({ client: fake.client, table, schoolIds: [schoolId] });
  for (const [prefix, feed] of [['ORDER#', 'order'], ['TRAFFIC#', 'traffic'], ['PUBLIC#', 'signals']]) {
    await db.send(new PutCommand({ TableName: table, Item: { ...load(feed), PK: prefix + schoolId, SK: load(feed).day } }));
  }
  const using = async run => {
    fake.calls.length = 0;
    await run();
    return new Set(accesses(fake.calls).map(([action, key]) => {
      assert.ok(key, action);
      return action + ' ' + key;
    }));
  };
  const check = (name, used) => {
    for (const call of used) assert.ok(allows(name, ...call.split(' ')), name + ' needs ' + call);
    assert.deepEqual(new Set([...used].map(c => c.split('#')[0])), new Set(granted(name)), name);
  };

  check('PolicyAdminFunction', await using(async () => {
    const done = await createPolicyAdmin(db, table)({ config: policy, approvedDigest: inspectPolicy(policy), previousVersion: null });
    assert.deepEqual(done, { schoolId, version: policy.version });
  }));
  check('ApiFunction', await using(async () => {
    const handler = createAwsHandler({ client: fake.client, table, audit() {}, clock: () => new Date('2027-01-07T14:05:00Z') });
    const call = async (routeKey, body, params) => {
      const r = await handler({ routeKey: routeKey.replace(' ', ' /v2/schools/{schoolId}/'), body: JSON.stringify(body), headers: { 'idempotency-key': 'k' },
        pathParameters: { schoolId, noticeId: 'event-day', ...params }, requestContext: { authorizer: { iam: { userArn: 'fixture-reviewer' } } } }, {});
      assert.ok(r.statusCode < 300, routeKey + ' ' + r.body);
      return JSON.parse(r.body);
    };
    await call('POST notices', notice);
    await call('GET notices/{noticeId}');
    await call('POST notices/{noticeId}/publish', { draftVersion: 1, expectedRevision: 0, reviewedClauses: notice.clauses.map(c => c.id) });
    const plan = await call('POST plans/resolve', load('request'));
    assert.equal(plan.children[0].advice.items.length, 1); // the order. The trip is hidden, so the road isn't listed
    await call('GET status');
    await call('GET revisions/{revision}/evidence/{clauseId}', undefined, { revision: '1', clauseId: notice.clauses[0].id });
  }));
});

test('the table, its history and its receipts stay if the stack is deleted or the table replaced', () => {
  assert.equal(Resources.Table.DeletionPolicy, 'Retain');
  assert.equal(Resources.Table.UpdateReplacePolicy, 'Retain');
});

test('each function is capped by its own boundary: its own log group, and nothing outside its job', () => {
  const caps = { ApiFunction: ['ApiBoundary', 'ApiLogs'], PolicyAdminFunction: ['AdminBoundary', 'AdminLogs'],
    NoticeAssistantFunction: ['AssistantBoundary', 'AssistantLogs'] };
  for (const [fn, [boundary, logs]] of Object.entries(caps)) {
    assert.deepEqual(Resources[fn].Properties.PermissionsBoundary, { Ref: boundary }, fn);
    assert.deepEqual(Resources[fn].Properties.LoggingConfig, { LogGroup: { Ref: logs } }, fn);
    const doc = Resources[boundary].Properties.PolicyDocument.Statement;
    const logWrites = doc.filter(s => s.Action.some(a => a.startsWith('logs:')));
    assert.deepEqual(logWrites.map(s => [s.Action, s.Resource]),
      [[['logs:CreateLogStream', 'logs:PutLogEvents'], { 'Fn::GetAtt': [logs, 'Arn'] }]], fn);
    for (const s of doc) {
      assert.notEqual(s.Resource, '*', `${boundary} ${s.Sid}`);
      assert.ok(s.Action.every(a => !a.endsWith('*')), `${boundary} ${s.Sid}`);
    }
  }
  assert.ok(!JSON.stringify(Resources.AssistantBoundary).includes('dynamodb:'));
  assert.ok(!JSON.stringify(Resources.ApiBoundary).includes('bedrock:') && !JSON.stringify(Resources.AdminBoundary).includes('bedrock:'));
});

test('writer and model inputs take one exact ARN, never a wildcard or a list', () => {
  const ok = (name, value) => new RegExp(Parameters[name].AllowedPattern).test(value);
  for (const name of ['OrderWriterArn', 'TrafficWriterArn', 'PublicWriterArn']) {
    assert.ok(ok(name, '') && ok(name, 'arn:aws:iam::123456789012:role/order-feed'), name);
    for (const bad of ['*', 'arn:aws:iam::123456789012:root', 'arn:aws:iam::123456789012:role/*', 'arn:aws:iam::*:role/x']) {
      assert.ok(!ok(name, bad), `${name} took ${bad}`);
    }
  }
  assert.equal(Parameters.ReviewModelArn.Type, 'String');
  assert.ok(ok('ReviewModelArn', 'arn:aws:bedrock:ap-southeast-2::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0'));
  for (const bad of ['*', 'arn:aws:bedrock:ap-southeast-2::foundation-model/*', 'arn:aws:bedrock:*::foundation-model/x',
    'arn:aws:bedrock:ap-southeast-2::foundation-model/a,arn:aws:bedrock:ap-southeast-2::foundation-model/b']) {
    assert.ok(!ok('ReviewModelArn', bad), bad);
  }
  // The assistant exists only with both a model and its ARN, and a model without an ARN is refused.
  assert.equal(JSON.stringify(Resources.NoticeAssistantFunction.Condition), '"HasNoticeAssistant"');
  assert.match(JSON.stringify(JSON.parse(read('infra/v2-template.json')).Conditions.HasNoticeAssistant), /ReviewModelArn/);
  assert.ok(JSON.parse(read('infra/v2-template.json')).Rules.AssistantNeedsOneModelArn);
});
