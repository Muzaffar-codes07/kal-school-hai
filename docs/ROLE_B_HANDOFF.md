# Role B handoff

`examples/S18.json` and `examples/S20.json` are B's review records: 24 facts, each with its page and
block. The seven facts that go to the API also have their exact wording. They are **not** the API format. `notice-review export` turns a
reviewed record into the format of `contracts/notices`. **No fact has been reviewed yet.**

## For everyone: scope that the circulars do not print

`contracts/notices` gives each clause a grade list "limited to the example". These values are the
team's choice, not the school's wording. A reviewer has to enter them, with a note, before export works.

| Clause | In the sample | Printed in the circular |
|---|---|---|
| S20-exam | Class 8 | "Middle and Senior classes", never defined |
| S20-request | Classes 1 to 5 | "junior classes", never defined |
| S20-transport | Classes 1 to 9 and 11 | No classes at all |
| S18-exam | Class 8, tests of 19 and 21 January | No classes and no dates; both dates come from S20 |

With those entries made, the export equals the two samples exactly (`tests/test_contract.py`).

## Role A: decisions and API

Please confirm:

1. `GET /notices/{id}` returns `notice`, `draftVersion`, `currentRevision` and `status`. The contract
   describes these in words only. I took the names from D's store and `contracts/errors.json`.
2. The reviewer's identity comes from the AWS sign-in, since `publish-s20.json` has no reviewer field.

For your information:

- S18 and S20 both say "Nursery to ...". The contract has no number for Nursery, so it is left out.
- S18 *advises* cameras on and N95 masks; S20 *instructs* N95 masks, RFID, winter uniform and a packed
  tiffin. The contract has no topic for these in January, so they stay in the review record.
- S20 gives no start date for "Nursery to V will continue in hybrid mode".
- No clause has an end date from the school. `through` is always the replay window, 22 January, so please
  do not show it to parents as an expiry date.

## Role C: parent screen

- Exact quotations for the API facts are in `examples/*.json` under `evidence`, if you want more than
  the summaries in `contracts/evidence.json`. Please ask A before adding them to the contract.
- S20 *requests* that junior pupils attend. It gives no pickup time, only "regular timings".
- Until a reviewer settles S20-exam, "your Class VIII test moved" is our reading, not a quotation.

## Role D: AWS, storage and integration

- `infra/seed.mjs` on `d/dynamodb` marks the sample clauses `approved: true` with reviewer
  `seed-script`. That is fine for a test table. For the demo, please publish through review instead,
  or label the data as seeded.
- The client signs with AWS SigV4 for `execute-api`, following `infra/template.yaml`. D has
  run it against the live API: sign-in works and the notice routes answer `NOT_BUILT_YET`. I still need a
  reviewer login.
- Suggested, your decision: a CI job that runs `uv run pytest` in `src/ingest`. The current check runs
  the Node tests only.
