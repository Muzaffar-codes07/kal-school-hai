# Kal School Hai? | Weekend handoff kit
> The real handler implements the [v1 contract](v1.md). The mock below is for fixture checks only.
See the [14 acceptance checks and AWS recording guide](acceptance/README.md).

Open [the work board](../docs/TEAM.md) to claim tasks. This folder contains sample JSON, local UI responses and an offline contract check. Keep it in a separate development folder. Nothing here deploys a service, verifies a source automatically, or writes to AWS.

## Start in five minutes

With Node.js 18+ and no install, run these from this folder.

```sh
node check.mjs
node mock.mjs after
```

In a second terminal in the same folder, run these requests or enter them into an API client.

```sh
curl -sS -H 'Content-Type: application/json' --data-binary @requests/family.json http://127.0.0.1:4174/v1/schools/sanskriti/plans/resolve
curl -sS http://127.0.0.1:4174/v1/schools/sanskriti/revisions/2/evidence/S20-exam
```

Set the web client's API origin to `http://127.0.0.1:4174`. Use the local mock only on your own computer. To switch examples, stop the process with Ctrl+C and restart with a different last argument. The mock recognises exact example bodies, regardless of JSON key order. The child references, grades and dates must match. Responses are canned, the mock has no write endpoints and all its responses identify the fixture mode. Its local CORS policy is unsuitable for deployment.

| Command | Request under requests/ | What C should see |
|---|---|---|
| `node mock.mjs before` | family.json | Revision 1. Both children hybrid. The older child’s test has no new date. |
| `node mock.mjs after` | family.json | Revision 2. VIII on campus, IV hybrid. Test on 22 Jan. No exact pickup time. |
| `node mock.mjs late` | family.json | Same final plan. For genuine proof, run the real service with reversed input order. |
| `node mock.mjs test` | test-yes.json, test-no.json or test-unknown.json | Attend a physical test, choose hybrid lessons or check the timetable respectively. |

No Node available? C can import the response JSON directly. B can edit copies of the proposed drafts. A can load the case pairs in any language. D can use them as expected results.

## Interfaces everyone agrees on

Use `/v1/schools/sanskriti` as the base path. The path supplies the school. All dates are school-local calendar dates in Asia/Kolkata. A owns DTOs and validation. A change includes a revised request/response pair and approval by the receiving developer.

| Producer to consumer | Handoff | Example and acceptance |
|---|---|---|
| B to A | `POST /notices` | Submit `notices/S18.json` or `notices/S20.json` as a draft. For S20 expect 201 and `{"noticeId":"S20","draftVersion":1}`. A production server assigns and validates IDs. Use stable IDs for this replay. |
| A to B | `GET /notices/{id}` | Return draft, source, proposed changes, draft version and current revision for private inspection. To correct a bad draft, reject it and submit a corrected one. |
| B to A | `POST /notices/{id}/publish` | An authenticated reviewer names every reviewed clause exactly once for this draft version in `requests/publish-s20.json` and sends `Idempotency-Key: demo-s20-v1`. See `responses/publish-s20.json`. Return the same receipt on retry. A second distinct stale command gets 409 and `responses/stale-write.json`. |
| A to D | `readHead(schoolId)` | One current, strongly consistent, complete snapshot for all siblings in a request. No head means an explicit missing state. Seed revision 0 before testing. |
| A to D | `commitRevision(command)` | A supplies validated clauses, evidence pointers, schoolId, draft ID and version, expectedRevision, reviewer, reviewedClauses, idempotency key and digest. D atomically checks versions, stores the next snapshot plus history, marks the reviewed draft published and saves the receipt. |
| C to A | `POST /plans/resolve` | Use `requests/family.json` and the matching file under `responses/`. Missing evidence gets a per-field unknown. Invalid requests get 422. An unavailable store gets 503. |
| A to C | `GET /revisions/{revision}/evidence/{clauseId}` | Return the corresponding record in `evidence.json` for that revision. In production resolve against accepted revision history. The mock serves the active case only. |

**Ownership detail.** B supplies an editable human review command or form. D restricts publication to the reviewer role. A validates the caller, scope, draft version and expected school revision before committing. Never trust an approved flag provided by an extractor or browser. No operator sign-in ready? Run a private, authenticated local review command that calls the same service code. Keep public routes read-only.

**Evidence detail.** The samples are paraphrases linked to originals. Each scope is deliberately limited to the example, including dates and grade filters. The through dates mark the fixture window. They do not establish that a school policy expired then. For live intake, B records the original bytes’ digest, reviewer, scope, checked time and precise supporting text or location. A checks every evidence ID against the accepted source. A parent saying YES changes only the private pupil context.

**Compatibility with the earlier reference.** Responses were generated from the team's existing plan function using the built-in historical examples. Replace the slash in each internal clause ID with a hyphen at the API boundary, e.g. `S20/exam` becomes `S20-exam`. Enforce unique mapped IDs. The sample path uses URL-safe IDs. For a local exercise using the earlier module, add the school from the path before calling `plan(snapshot, request)`. Only the approved snapshot contains `approved: true`. Do not copy a model's judgement into this field.

## Acceptance checks on the real build

1. Isolate two clean runs. In the first, publish S18 then S20. In the other, publish S20 then the previously unseen S18. Resolve the same family after each publication. Compare the final child actions, test date, bus uncertainty and evidence IDs. Do not use timestamps or arrival order to decide. A hash-only duplicate check cannot pass the second case by itself.
2. Publish the same request twice with the same command key. The receipt matches. Try different content with that key and expect rejection. Race two different valid publications at one expected revision. Only one commits. Reload and review the other before retrying.
3. Change only a bus rule. Lessons and the exam survive. Add a conflicting exam date with equal authority and issue date. The app flags review and avoids choosing an unsupported date.
4. Break extraction or submit an unreadable notice. The committed plan is unchanged. Show the checked time, flag any uncertainty and allow supervised manual entry.
5. In the optional S14 replay, change only test membership. Different actions must appear without a school-wide update. It is an independent December scenario. Do not append it to January fixtures without setting the correct covered dates.
6. Run the real build, match a phone response to a sanitised Lambda request ID and DynamoDB revision, then save the release commit and recording. Verify signed-out access before submission.

## Evidence

[S18 school circular](https://sanskritischool.edu.in/News2026/Jan/January18.pdf) · [S20 school circular](https://sanskritischool.edu.in/News2026/Jan/JAN%2020_School%20_Offline%20Class%20Advisory.pdf) · [S14 school circular](https://sanskritischool.edu.in/News2025/Dec/DECEMBER%2014%2C2025.pdf) · [AWS transactions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html)

Use sample pupils only. The two dates in January refer to the year 2026. The December test is from 2025. These are historical replays. The fixtures are hand-encoded, and the kit does not include a school PDF or proof of live extraction. The team should review and understand any reused work and acknowledge AI coding assistance in the write-up.

## Optional check for D and C

Run `node probe.mjs after http://127.0.0.1:4174` while the after mock is running. To repeat against your own authorised test service, set up the matching case first, then pass that service’s base URL instead. Choose one of `before`, `after`, `late`, `test-yes`, `test-no` and `test-unknown`. For any of the final three, start the mock in `test` mode. The probe sends a fictional read-only planning request and retrieves evidence. It does not seed, publish, change or erase data. It compares the required fields and sample source IDs, allowing different positive revision numbers.

`errors.json` lists the four suggested integration error responses. Unknown facts within a valid plan still return 200. The fixture server only implements plan and evidence lookups. Test authorisation, errors and writes separately against the real service.

