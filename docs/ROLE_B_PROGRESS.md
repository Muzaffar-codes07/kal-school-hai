# Role B progress

Last updated: Saturday, 19 December 2026. How to run everything: [review/README.md](../review/README.md).

## Done

- S18 and S20 read into `examples/`: 10 and 14 facts with page and block. Only the seven facts that go
  to the API are quoted there. The other quotes stay on the reviewer's computer.
- Every quotation, topic, value, date and grade checked against the PDFs. The files are byte-identical to the
  school's public copies.
- Validation, review command, and export to the team's notice format.
- Client for the three reviewer routes. `publish` sends `reviewedClauses`, the clause IDs of the facts
  marked reviewed, for the exact draft version the API holds. Tested against a mock and, on B's
  computer, the real Lambda code with a simulated sign-in.
- **S18 and S20 published on the live API (#19), 18 December 2026.** Muzaffar did it with the client from #46, and
  Vedanshu confirmed both orders ([#14](https://github.com/Muzaffar-codes07/kal-school-hai/issues/14)). The API records
  Muzaffar's sign-in as `reviewer`, not Shivam. Shivam's name is in `examples/*.json`.
- A wrong field can be corrected before publishing (#19). Tested on one computer against the real API code: a bus fact
  without Classes I to V became draft 1, the corrected one draft 2, and only draft 2 could be published.
- Errors show only a code from the contract and the next step. Successful replies show only the fields and values
  listed in `api_output.py`. Raw replies, AWS login errors and tracebacks stay off the terminal, because it may be
  recorded. Merged in #49.
- The same client against real AWS replies, [run by Muzaffar](https://github.com/Muzaffar-codes07/kal-school-hai/pull/49#pullrequestreview-6421053718) on 19 December,
  reading only: `status` for both notices, a missing draft, a wrong address and a refused sign-in. The 12 replies saved
  from the runs on 18 December also pass.
- Every source link on the live page opens the right notice (#21). Tuhin [opened all six](https://github.com/Muzaffar-codes07/kal-school-hai/issues/21#issuecomment-7849954665),
  which lead to the 20 January notice. Muzaffar and Vedanshu saw the same six panels. On B's computer, all nine "Why?"
  buttons of the local page (three on the 18 January plan, six on the 20 January plan) name the right notice and
  paragraph, and both links open that notice in the browser.
- A failed or wrong reading changes nothing (#20). Tested with stand-ins: an unreadable PDF or a wrong reading changes
  neither the reviewed record nor anything published on the mock API.
- Human review of the seven API facts by Shivam, against the original PDFs: 7 of 24 facts (#17, closed).
  S18-F01, S20-F01 and S20-F02 are confirmed. S18-F04, S20-F05, S20-F06 and S20-F12 are corrected.
- Classes for those four corrected facts. They are the team's interpretation of the sample data, not the
  school's wording, see [ROLE_B_HANDOFF.md](ROLE_B_HANDOFF.md).
- S18 and S20 validate with 0 errors, and both exports have the same content as the team samples.

## Not done

- [ ] Human review of the other 17 facts. None of them goes to the API.
- [ ] The school's own meaning of three points in S20: which grades are "Middle and Senior classes" (F12), which are
      "junior classes" (F05), and what will be "available in the CT_GC" (F13).
- [ ] `submit` and `publish` on AWS with the client from #49. Both notices were published with the one from #46.
- [ ] The reader test result (#26, Tuhin) in the write-up, and then the final text for Vedanshu (#22). See
      [ROLE_B_HANDOFF.md](ROLE_B_HANDOFF.md).

**Skipped:** Bedrock extraction (#20, "if time"), as Shivam decided on 18 December. Nothing was started. It would
implement `NoticeExtractor` in `ingest/parser.py`.

## Validation warnings

`validate` gives five warnings and no errors. They are expected and should stay visible:

| Fact | Field | Why |
|---|---|---|
| S18-F04 | `grade` VIII | S18 names no class for the tests |
| S18-F04 | `previousDates` 19 and 21 January | Printed in S20 (point 3), not in S18 |
| S20-F05 | `grade` I to V | S20 says only "junior classes" |
| S20-F06 | `grade` I to IX and XI | S20 names no class for the buses |
| S20-F12 | `grade` VIII | S20 says only "Middle and Senior classes" |

## How it works

`pdf_extractor` splits a PDF into numbered blocks. `parser` turns sentences into facts with fixed rules.
`validator` reads each quoted sentence again and compares every field with it, so a
fact that contradicts its sentence, has an unknown topic or is missing stops the export. A person reviews. `contract` converts the record to the
team format, and `api_client` sends it.

Fixed rules are repeatable and need no AWS access, but they only know wording like these two notices.
Unknown sentences are listed and block publication. There is no OCR, so scanned PDFs are refused.
`KSH_REVIEWERS` prevents mistakes; the API has to enforce who may publish.

**Retries.** A lost reply or a 503 is sent again, up to three times, with the same key and the same body.
The key is made from the notice, draft version and expected revision, not from the clause list. So a
changed list under a used key is refused (`KEY_REUSED`) and can never pass as a new request.

## Changed when moving into this repository

| Before | Now | Why |
|---|---|---|
| Facts sent to the API as they are | `contract.py` exports clauses | Match `contracts/notices` |
| Reviewer name and token sent | AWS sign-in; body has `draftVersion`, `expectedRevision` and `reviewedClauses` | Match `publish-s20.json` and D's template |
| `draftVersion` in the record | `reviewVersion` | The API assigns `draftVersion` |
| Every fact needed review to publish | Every fact that is *sent* does | The other facts never leave the record |
| PDFs stored with the data | Downloaded, ignored by git | Team rule |

Outside `src/ingest`, `review` and `examples`, B changed only these two files, [WRITEUP.md](WRITEUP.md),
[CREDITS.md](CREDITS.md), the links to them in the README, and B's own empty `.gitkeep` placeholders.

## Test results in this repository, 19 December 2026

Run on `main` at 23f95a7. The code is the same as in #49; only the README has changed since.

| Command | Result |
|---|---|
| `npm test` (team) | 136 passed, 0 failed, 1 skipped (needs AWS) |
| `uv run pytest -ra` in `src/ingest` | 329 passed, 0 failed, 0 skipped, with the PDFs and the `aws` extra |
| The same without either, as in a fresh checkout | 169 passed, 160 skipped |
| This client against the real Lambda code and the memory store, both orders (18 December, same code) | Published as revisions 1 and 2. Lost replies retried, wrong lists and sign-ins refused |
| `uv run ruff check .`, `ruff format --check .`, `uv run mypy` | Clean |

These runs made no calls to AWS. The live results above are Muzaffar's, Vedanshu's and Tuhin's. Muzaffar and Vedanshu
also ran the 329 Python tests on #49. GitHub's check runs only `npm test`.
