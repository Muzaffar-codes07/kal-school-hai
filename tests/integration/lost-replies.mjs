// What a publisher sees when requests overlap or AWS's reply goes missing.
// `clientWith(hook)` gives a client whose every DynamoDB call goes through `hook(commandName, send)`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from '../../contracts/mock.mjs';

const school = 'sanskriti';
const publish = (noticeId, extra) => ({
  schoolId: school,
  noticeId,
  draftVersion: 1,
  expectedRevision: 0,
  idempotencyKey: `demo-${noticeId}-v1`,
  digest: `digest-${noticeId}`,
  reviewer: 'reviewer-1',
  clauses: load('notices/' + noticeId).clauses,
  ...extra,
});
const receipt = { schoolId: school, noticeId: 'S18', revision: 1 };
const named = (name) => Object.assign(Error(name), { name });
const isWrite = (commandName) => commandName.startsWith('TransactWrite');

export function lostReplyTests(name, makeStores) {
  const it = (title, body) => test(`${name}: ${title}`, async () => {
    const { store, withHook } = makeStores();
    await store.seedSchool(school);
    for (const id of ['S18', 'S20']) await store.saveDraft(school, load('notices/' + id), id);
    await body(store, withHook);
    assert.equal(await store.readRevision(school, 2), null, 'nothing was published twice');
  });

  it('a retry that overlaps its first attempt gets the same receipt', async (store, withHook) => {
    let published;
    const slow = withHook(async (_, send) => {
      if (published) {
        await published;
        return send();
      }
      let done;
      published = new Promise((resolve) => { done = resolve; });
      const reply = await send(); // the first read finds no receipt yet
      await store.commitRevision(publish('S18'));
      done();
      return reply;
    });
    assert.deepEqual(await slow.commitRevision(publish('S18')), receipt);
  });

  it('a publish that was saved succeeds even if its reply is lost', async (store, withHook) => {
    const unlucky = withHook(async (commandName, send) => {
      const reply = await send();
      if (isWrite(commandName)) throw named('TimeoutError');
      return reply;
    });
    assert.deepEqual(await unlucky.commitRevision(publish('S18')), receipt);
  });

  // Cancels every write, as DynamoDB does when transactions clash, and lets `winner` in at the last one.
  const crowded = (store, winner) => {
    let writes = 0;
    return async (commandName, send) => {
      if (!isWrite(commandName)) return send();
      if (++writes === 4) await store.commitRevision(winner);
      throw named('TransactionCanceledException');
    };
  };

  it('a publish saved by its twin during the last attempt succeeds', async (store, withHook) => {
    const last = withHook(crowded(store, publish('S18')));
    assert.deepEqual(await last.commitRevision(publish('S18')), receipt);
  });

  it('losing to another notice during the last attempt says so', async (store, withHook) => {
    const last = withHook(crowded(store, publish('S20')));
    await assert.rejects(last.commitRevision(publish('S18')), { code: 'STALE_REVISION', currentRevision: 1 });
  });

  it('a publish that was not saved is a store failure, and a retry then works', async (store, withHook) => {
    const down = withHook(async (commandName, send) => {
      if (isWrite(commandName)) throw named('TimeoutError');
      return send();
    });
    await assert.rejects(down.commitRevision(publish('S18')), { code: 'STORE_UNAVAILABLE' });
    assert.equal((await store.readHead(school)).revision, 0);
    assert.deepEqual(await store.commitRevision(publish('S18')), receipt);
  });

  it('a clash while reading is tried again', async (store, withHook) => {
    let clashes = 0;
    const busy = withHook(async (commandName, send) => {
      if (!isWrite(commandName) && ++clashes === 1) throw named('TransactionCanceledException');
      return send();
    });
    assert.deepEqual(await busy.commitRevision(publish('S18')), receipt);
  });
}
