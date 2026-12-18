# Role B progress

Last updated: Friday, 18 December 2026. How to run everything: [review/README.md](../review/README.md).

## Done

- S18 and S20 read into `examples/`: 10 and 14 facts with page and block. Only the seven facts that go
  to the API are quoted there. The other quotes stay on the reviewer's computer.
- Every quotation, topic, value, date and grade checked against the PDFs. The files are byte-identical to the
  school's public copies.
- Validation, review command, and export to the team's notice format.
- Client for the three reviewer routes, tested against a **mock only**.

## Not done

- [ ] Human review: 0 of 24 facts.
- [ ] Three unclear points in S20: which grades are "Middle and Senior classes" (F12), which are
      "junior classes" (F05), and what will be "available in the CT_GC" (F13).
- [ ] Scope for S20-F06 and S18-F04, see [ROLE_B_HANDOFF.md](ROLE_B_HANDOFF.md).
- [ ] Submit and publish through the real API. The notice routes are not built yet.
- [ ] Bedrock extraction, planned for Saturday: implement `NoticeExtractor` in `ingest/parser.py`.

## How it works

`pdf_extractor` splits a PDF into numbered blocks. `parser` turns sentences into facts with fixed rules.
`validator` reads each quoted sentence again and compares every field with it, so a
fact that contradicts its sentence, has an unknown topic or is missing stops the export. A person reviews. `contract` converts the record to the
team format, and `api_client` sends it.

Fixed rules are repeatable and need no AWS access, but they only know wording like these two notices.
Unknown sentences are listed and block publication. There is no OCR, so scanned PDFs are refused.
`KSH_REVIEWERS` prevents mistakes; the API has to enforce who may publish.

## Changed when moving into this repository

| Before | Now | Why |
|---|---|---|
| Facts sent to the API as they are | `contract.py` exports clauses | Match `contracts/notices` |
| Reviewer name and token sent | AWS sign-in; body has two fields | Match `publish-s20.json` and D's template |
| `draftVersion` in the record | `reviewVersion` | The API assigns `draftVersion` |
| Every fact needed review to publish | Every fact that is *sent* does | The other facts never leave the record |
| PDFs stored with the data | Downloaded, ignored by git | Team rule |

Nothing outside `src/ingest`, `review`, `examples` and these two files was changed, apart from removing
B's own empty `.gitkeep` placeholders.

## Test results in this repository, 18 December 2026

| Command | Result |
|---|---|
| `npm test` (team) | Passes, same as on `main` |
| `uv run pytest -ra` in `src/ingest` | 160 passed, 0 failed, 0 skipped, with the PDFs and the `aws` extra |
| The same without either, as in a fresh checkout | 39 passed, 121 skipped |
| `uv run ruff check .`, `ruff format --check .`, `uv run mypy` | Clean |

API calls to a real service: none.
