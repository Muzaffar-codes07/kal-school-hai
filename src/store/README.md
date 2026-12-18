# Store

Owner: D · Muzaffar. Used by `src/api`.

```js
import { createMemoryStore } from './memory.mjs';

const store = createMemoryStore();
await store.seedSchool('sanskriti');
const snapshot = await store.readHead('sanskriti');
```

The in-memory store works today. The DynamoDB one will have the same functions and must pass the same tests, so the API code won't change.

| Function | Returns |
|---|---|
| `seedSchool(schoolId)` | Nothing. Creates revision 0, and never overwrites a school that exists |
| `readHead(schoolId)` | `{ schoolId, revision, clauses, evidence }`, or `null` for an unknown school |
| `readRevision(schoolId, revision)` | The same, plus `noticeId` and `reviewer`, or `null`. Use it for the evidence route |
| `saveDraft(schoolId, notice, noticeId)` | `{ noticeId, draftVersion }`. Saving again gives the next version |
| `readDraft(schoolId, noticeId)` | `{ noticeId, draftVersion, status, notice }`, or `null`. Status is `NEEDS_REVIEW` or `PUBLISHED` |
| `commitRevision(command)` | The receipt: `{ schoolId, noticeId, revision }`. A retry gets the same one |
| `readReceipt(command)` | The receipt of an earlier publish with this key, or `null`. It doesn't need `reviewer`, `clauses` or `evidence`. Check it before refusing a draft that is already published |

## Publishing

```js
await store.commitRevision({
  schoolId, noticeId, draftVersion, expectedRevision,
  idempotencyKey, // from the Idempotency-Key header
  digest,         // a hash of the request body
  reviewer,       // who approved it
  clauses,        // the full set for the new revision, not only the new ones
  evidence,       // the source for each clause ID
});
```

The store checks versions and saves everything together. It does **not** check dates, grades, or which notice is newer. `src/domain` does that first.

| Error `code` | Suggested reply | Meaning |
|---|---|---|
| `STALE_REVISION` | 409 | Someone published first. `currentRevision` is on the error |
| `STALE_DRAFT` | 409 | The draft was edited or already published |
| `KEY_REUSED` | 409 | Same key, different request |
| `SCHOOL_NOT_FOUND`, `DRAFT_NOT_FOUND` | 404 | |
| `INVALID_COMMAND` | 422 | `fields` lists what is missing |
| `STORE_UNAVAILABLE` | 503 | AWS did not answer, and no receipt was found. Retry with the same key |
