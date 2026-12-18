# Role B progress

Last updated: Friday, 18 December 2026. How to run everything: [review/README.md](../review/README.md).

## Done

- S18 and S20 read into `examples/`: 10 and 14 facts with page and block. Only the seven facts that go
  to the API are quoted there. The other quotes stay on the reviewer's computer.
- Every quotation, topic, value, date and grade checked against the PDFs. The files are byte-identical to the
  school's public copies.
- Validation, review command, and export to the team's notice format.
- Client for the three reviewer routes. `publish` sends `reviewedClauses`, the clause IDs of the facts
  marked reviewed, for the exact draft version the API holds. Tested against a mock and, on this
  computer, the real Lambda code: `main` with #38 merged (267b959), and the same with #36 (1e3fed7) on top.
  Both with DynamoDB Local and a simulated sign-in. **Never against the live API.**
- Human review of the seven API facts by Shivam, against the original PDFs: 7 of 24 facts.
  S18-F01, S20-F01 and S20-F02 are confirmed. S18-F04, S20-F05, S20-F06 and S20-F12 are corrected.
- Classes for those four corrected facts. They are the team's interpretation of the sample data, not the
  school's wording, see [ROLE_B_HANDOFF.md](ROLE_B_HANDOFF.md).
- S18 and S20 validate with 0 errors, and both exports have the same content as the team samples.

## Not done

- [ ] Human review of the other 17 facts. None of them goes to the API.
- [ ] The school's own meaning of three points in S20: which grades are "Middle and Senior classes" (F12), which are
      "junior classes" (F05), and what will be "available in the CT_GC" (F13).
- [ ] Submit and publish through the real API (#19). The API is merged (#38). This waits for #36 to be merged
      and deployed with the publisher's ARN in `ReviewerArns`. Two points that were open are settled:
  - **Sign-in:** S20 is published from Muzaffar's AWS sign-in, with this review client. The API will
    therefore record Muzaffar's sign-in as `reviewer`, not Shivam. Shivam's name is in `examples/*.json`.
  - **Statement:** the publish request carries `reviewedClauses`, as in
    `contracts/requests/publish-s20.json`. See [ROLE_B_HANDOFF.md](ROLE_B_HANDOFF.md).
- [ ] Bedrock extraction (#20): not started. It is skipped unless everything is live by Saturday
      19 December, 12:00 IST. It would implement `NoticeExtractor` in `ingest/parser.py`.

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

## Test results in this repository, 18 December 2026

Run on `main` at 267b959, with the changes of this client added.

| Command | Result |
|---|---|
| `npm test` (team) | 91 passed, 0 failed, 1 skipped (needs AWS) |
| `uv run pytest -ra` in `src/ingest` | 186 passed, 0 failed, 0 skipped, with the PDFs and the `aws` extra |
| The same without either, as in a fresh checkout | 40 passed, 146 skipped |
| This client against the real Lambda code, without and with #36, DynamoDB Local | S18 then S20 published, lost replies retried, wrong lists refused |
| The mock against the same code, 400 random requests | Same status and body every time |
| `uv run ruff check .`, `ruff format --check .`, `uv run mypy` | Clean |

API calls to a real service: none.
