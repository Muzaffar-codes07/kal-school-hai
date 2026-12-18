// Every store must pass these tests: the in-memory one today, DynamoDB next.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { load } from '../../contracts/mock.mjs';

const school = 'sanskriti';
const clausesOf = (...ids) => ids.flatMap((id) => load('notices/' + id).clauses);
const namesOf = (noticeId) => clausesOf(noticeId).map(({ id }) => id);

const command = (noticeId, expectedRevision, extra = {}) => ({
  schoolId: school,
  noticeId,
  draftVersion: 1,
  expectedRevision,
  idempotencyKey: `demo-${noticeId}-v1`,
  digest: `digest-${noticeId}`,
  reviewer: 'reviewer-1',
  clauses: clausesOf(noticeId),
  evidence: {},
  ...extra,
});

export function storeContract(name, makeStore) {
  const it = (title, body) => test(`${name}: ${title}`, async () => body(await makeStore()));

  const ready = async (store, ...ids) => {
    await store.seedSchool(school);
    for (const id of ids) await store.saveDraft(school, load('notices/' + id), id);
    return store;
  };

  it('an unknown school has no head', async (store) => {
    assert.equal(await store.readHead(school), null);
  });

  it('a seeded school starts empty at revision 0', async (store) => {
    await ready(store);
    assert.deepEqual(await store.readHead(school), { schoolId: school, revision: 0, clauses: [], evidence: {} });
  });

  it('seeding again keeps published data', async (store) => {
    await ready(store, 'S18');
    await store.commitRevision(command('S18', 0));
    await store.seedSchool(school);
    assert.equal((await store.readHead(school)).revision, 1);
  });

  it('a corrected draft gets the next version', async (store) => {
    await ready(store);
    const notice = load('notices/S20');
    assert.deepEqual(await store.saveDraft(school, notice, 'S20'), { noticeId: 'S20', draftVersion: 1 });
    const fixed = { ...notice, issued: '2026-01-21' };
    assert.deepEqual(await store.saveDraft(school, fixed, 'S20'), { noticeId: 'S20', draftVersion: 2 });
    assert.deepEqual(await store.readDraft(school, 'S20'), {
      noticeId: 'S20', draftVersion: 2, status: 'NEEDS_REVIEW', notice: fixed,
    });
  });

  it('a draft that was never saved is null', async (store) => {
    await ready(store);
    assert.equal(await store.readDraft(school, 'S20'), null);
  });

  it('publishing returns the agreed receipt and moves the head', async (store) => {
    await ready(store, 'S18', 'S20');
    await store.commitRevision(command('S18', 0));
    const both = clausesOf('S18', 'S20');
    const receipt = await store.commitRevision(command('S20', 1, { clauses: both, evidence: load('evidence') }));
    assert.deepEqual(receipt, load('responses/publish-s20'));
    assert.deepEqual(await store.readHead(school), {
      schoolId: school, revision: 2, clauses: both, evidence: load('evidence'),
    });
    assert.equal((await store.readDraft(school, 'S20')).status, 'PUBLISHED');
  });

  it('older revisions stay readable', async (store) => {
    await ready(store, 'S18', 'S20');
    await store.commitRevision(command('S18', 0));
    await store.commitRevision(command('S20', 1));
    assert.deepEqual(await store.readRevision(school, 1), {
      schoolId: school, revision: 1, clauses: clausesOf('S18'), evidence: {}, noticeId: 'S18', reviewer: 'reviewer-1',
    });
    assert.equal(await store.readRevision(school, 3), null);
  });

  it('two editors at once: one wins, the other is told to look again', async (store) => {
    await ready(store, 'S14', 'S18', 'S20');
    await store.commitRevision(command('S14', 0));
    const results = await Promise.allSettled([
      store.commitRevision(command('S18', 1)),
      store.commitRevision(command('S20', 1)),
    ]);
    const lost = results.filter((r) => r.status === 'rejected');
    assert.equal(lost.length, 1);
    assert.deepEqual(
      { error: lost[0].reason.code, currentRevision: lost[0].reason.currentRevision },
      load('responses/stale-write'),
    );
    const loser = results[0].status === 'rejected' ? 'S18' : 'S20';
    assert.equal((await store.readDraft(school, loser)).status, 'NEEDS_REVIEW');
    const retry = await store.commitRevision(command(loser, 2, { clauses: clausesOf('S18', 'S20') }));
    assert.equal(retry.revision, 3);
    assert.deepEqual((await store.readHead(school)).clauses, clausesOf('S18', 'S20'));
  });

  it('a retry after a lost reply returns the first receipt', async (store) => {
    await ready(store, 'S18', 'S20');
    const first = await store.commitRevision(command('S18', 0));
    await store.commitRevision(command('S20', 1));
    assert.deepEqual(await store.commitRevision(command('S18', 0)), first);
    assert.equal((await store.readHead(school)).revision, 2);
    assert.equal(await store.readRevision(school, 3), null);
  });

  it('the receipt of an earlier publish can be looked up', async (store) => {
    await ready(store, 'S18');
    const { clauses, evidence, reviewer, ...request } = command('S18', 0);
    assert.equal(await store.readReceipt(request), null);
    const receipt = await store.commitRevision(command('S18', 0));
    assert.deepEqual(await store.readReceipt(request), receipt);
    await assert.rejects(store.readReceipt({ ...request, digest: 'something-else' }), { code: 'KEY_REUSED' });
    await assert.rejects(store.readReceipt({ ...request, idempotencyKey: undefined }), {
      code: 'INVALID_COMMAND', fields: ['idempotencyKey'],
    });
  });

  for (const [what, change] of [
    ['content', { digest: 'something-else' }],
    ['expected revision', { expectedRevision: 1 }],
    ['draft version', { draftVersion: 2 }],
    ['school', { schoolId: 'another-school' }],
  ]) {
    it(`the same key with a different ${what} is refused`, async (store) => {
      await ready(store, 'S18');
      await store.seedSchool('another-school');
      await store.commitRevision(command('S18', 0));
      await assert.rejects(store.commitRevision(command('S18', 0, change)), { code: 'KEY_REUSED' });
      assert.equal((await store.readHead(school)).revision, 1);
      assert.equal((await store.readHead('another-school')).revision, 0);
    });
  }

  it('a draft edited after review cannot be published', async (store) => {
    await ready(store, 'S18', 'S18');
    await assert.rejects(store.commitRevision(command('S18', 0)), { code: 'STALE_DRAFT' });
    assert.equal((await store.readHead(school)).revision, 0);
    assert.equal(await store.readRevision(school, 1), null);
  });

  it('a published draft cannot be published again under a new key', async (store) => {
    await ready(store, 'S18');
    await store.commitRevision(command('S18', 0));
    await assert.rejects(
      store.commitRevision(command('S18', 1, { idempotencyKey: 'second' })),
      { code: 'STALE_DRAFT' },
    );
  });

  it('a draft needs a known school', async (store) => {
    await assert.rejects(store.saveDraft(school, load('notices/S18'), 'S18'), { code: 'SCHOOL_NOT_FOUND' });
  });

  it('publishing needs a known school and a saved draft', async (store) => {
    await assert.rejects(store.commitRevision(command('S18', 0)), { code: 'SCHOOL_NOT_FOUND' });
    await store.seedSchool(school);
    await assert.rejects(store.commitRevision(command('S18', 0)), { code: 'DRAFT_NOT_FOUND' });
  });

  it('publishing without a reviewer or a key is refused', async (store) => {
    await ready(store, 'S18');
    for (const field of ['reviewer', 'idempotencyKey', 'digest']) {
      await assert.rejects(store.commitRevision(command('S18', 0, { [field]: undefined })), { code: 'INVALID_COMMAND' });
    }
    assert.equal((await store.readHead(school)).revision, 0);
  });

  it('the review is saved with the revision: who, which clauses, which draft and when', async (store) => {
    await ready(store, 'S20', 'S20');
    const start = Date.now();
    await store.commitRevision(command('S20', 0, { draftVersion: 2, reviewedClauses: namesOf('S20') }));
    const { reviewer, review } = await store.readRevision(school, 1);
    const { at, ...rest } = review;
    assert.equal(reviewer, 'reviewer-1');
    assert.deepEqual(rest, { draftVersion: 2, clauses: namesOf('S20') });
    assert.equal(new Date(at).toISOString(), at);
    assert(start <= Date.parse(at) && Date.parse(at) <= Date.now());
    assert(!('review' in (await store.readHead(school))), 'the family route never sees it');
  });

  it('a retry keeps the first review exactly as it was saved', async (store) => {
    await ready(store, 'S20');
    const reviewed = command('S20', 0, { reviewedClauses: namesOf('S20') });
    const receipt = await store.commitRevision(reviewed);
    const saved = await store.readRevision(school, 1);
    assert(saved.review);
    await wait(5);
    assert.deepEqual(await store.commitRevision(reviewed), receipt);
    assert.deepEqual(await store.readRevision(school, 1), saved);
  });

  it('the reviewed clauses can come in any order', async (store) => {
    await ready(store, 'S20');
    const receipt = await store.commitRevision(command('S20', 0, { reviewedClauses: namesOf('S20').reverse() }));
    assert.equal(receipt.revision, 1);
    assert.equal((await store.readRevision(school, 1)).review.clauses.length, 5);
  });

  for (const [what, change] of [
    ['leaves out a clause', (all) => all.slice(1)],
    ['adds a clause the draft does not have', (all) => [...all, 'S18-lessons']],
    ['swaps in a clause from another notice', (all) => ['S18-lessons', ...all.slice(1)]],
    ['names one clause twice and misses another', (all) => [all[0], ...all.slice(0, -1)]],
    ['names nothing', () => []],
  ]) {
    it(`a review that ${what} is refused`, async (store) => {
      await ready(store, 'S20');
      const wrong = command('S20', 0, { reviewedClauses: change(namesOf('S20')) });
      await assert.rejects(store.commitRevision(wrong), { code: 'REVIEW_INCOMPLETE' });
      assert.equal((await store.readHead(school)).revision, 0);
      assert.equal((await store.readDraft(school, 'S20')).status, 'NEEDS_REVIEW');
    });
  }

  it('a review of an older draft is refused', async (store) => {
    await ready(store);
    const notice = load('notices/S20');
    await store.saveDraft(school, { ...notice, clauses: notice.clauses.slice(1) }, 'S20');
    await store.saveDraft(school, notice, 'S20');
    const older = command('S20', 0, { draftVersion: 1, reviewedClauses: namesOf('S20').slice(1) });
    await assert.rejects(store.commitRevision(older), { code: 'STALE_DRAFT' });
    assert.equal((await store.readHead(school)).revision, 0);
  });

  it('a review in the wrong shape is refused', async (store) => {
    await ready(store, 'S20');
    for (const reviewedClauses of [null, 'S20-exam', {}, [1], ['']]) {
      await assert.rejects(store.commitRevision(command('S20', 0, { reviewedClauses })), {
        code: 'INVALID_COMMAND', fields: ['reviewedClauses'],
      });
    }
    assert.equal((await store.readHead(school)).revision, 0);
  });

  it('changing a returned or submitted object never changes stored data', async (store) => {
    await ready(store, 'S18');
    const sent = command('S18', 0);
    await store.commitRevision(sent);
    sent.clauses[0].value = 'CHANGED';
    const head = await store.readHead(school);
    head.clauses[0].value = 'CHANGED';
    (await store.readDraft(school, 'S18')).notice.issued = 'CHANGED';
    assert.deepEqual((await store.readHead(school)).clauses, clausesOf('S18'));
    assert.deepEqual((await store.readRevision(school, 1)).clauses, clausesOf('S18'));
    assert.equal((await store.readDraft(school, 'S18')).notice.issued, '2026-01-18');
  });
}
