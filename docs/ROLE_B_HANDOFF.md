# Role B handoff

`examples/S18.json` and `examples/S20.json` are B's review records: 24 facts, each with its page and
block. The seven facts that go to the API also have their exact wording. They are **not** the API format. `notice-review export` turns a
reviewed record into the format of `contracts/notices`. **Shivam checked the seven API
facts against the original PDFs on 18 December 2026. The other 17 facts are not reviewed.**

## For everyone: scope that the circulars do not print

`contracts/notices` gives each clause a grade list "limited to the example". These values are the
team's choice, not the school's wording. They are recorded as reviewer corrections, each with a note saying
so, and `validate` keeps warning that the circulars do not print them.

| Clause | In the sample | Printed in the circular |
|---|---|---|
| S20-exam | Class 8 | "Middle and Senior classes", never defined |
| S20-request | Classes 1 to 5 | "junior classes", never defined |
| S20-transport | Classes 1 to 9 and 11 | No classes at all |
| S18-exam | Class 8, tests of 19 and 21 January | No classes and no dates; both dates come from S20 |

The export has the same content as the two samples. Only the order of the S20 clauses differs.

## For everyone: where each date comes from

| Fact (clause) | Printed in its own notice | From another notice | Filled in by the replay window | Unknown |
|---|---|---|---|---|
| S18-F01 (S18-lessons) | Starts 19 January, "until further notice" | | `through` | End date |
| S18-F04 (S18-exam) | | Old test dates 19 and 21 January, from S20 point 3 | `from`, `through` | New test date, start, end |
| S20-F01 (S20-senior) | Starts 21 January | | `through` | End date |
| S20-F02 (S20-junior) | "till further notice" | | `from`, `through` | Start and end date |
| S20-F05 (S20-request) | | | `from`, `through` | Start and end date |
| S20-F06 (S20-transport) | | | `from`, `through` | Start, end and pickup time |
| S20-F12 (S20-exam) | Tests move from 19 and 21 to 22 January | | `from`, `through` | |

- **22 January has two meanings.** In `newDate` it is the school's new test date. In `through` it is only
  the last day of our replay. Never show `from` or `through` to parents.
- The exported JSON does not mark which dates are ours. Unknown dates stay `null` in `examples/*.json`,
  `export` lists the window dates on the terminal, and the S18-F04 note names S20 as the source.
- Checked on 18 December against the code in #38 (6b19c4d), in memory: the plan and evidence replies
  contain neither `from` nor `through`, and `pickupTime` is `null`.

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
- "Your Class VIII test moved" is our reading, not a quotation. The review recorded it as a team
  interpretation, so please keep the caution about checking the class.

## Role D: AWS, storage and integration

- `infra/seed.mjs` on `d/dynamodb` marks the sample clauses `approved: true` with reviewer
  `seed-script`. That is fine for a test table. For the demo, please publish through review instead,
  or label the data as seeded.
- The client signs with AWS SigV4 for `execute-api`, following `infra/template.yaml`. D has
  run it against the live API: sign-in works and the notice routes answer `NOT_BUILT_YET`. I still need a
  reviewer login.
- Suggested, your decision: a CI job that runs `uv run pytest` in `src/ingest`. The current check runs
  the Node tests only.
