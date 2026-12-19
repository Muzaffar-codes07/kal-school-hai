# Role B handoff

`examples/S18.json` and `examples/S20.json` are B's review records: 24 facts, each with its page and
block. The seven facts that go to the API also have their exact wording. They are **not** the API format. `notice-review export` turns a
reviewed record into the format of `contracts/notices`. **Shivam checked the seven API
facts against the original PDFs on 18 December 2026. The other 17 facts are not reviewed.**

## Status, 19 December 2026

**Done**

| Work | Evidence |
|---|---|
| Seven facts checked against the PDFs, and classes decided ([#17](https://github.com/Muzaffar-codes07/kal-school-hai/issues/17), closed) | Shivam's records in `examples/`, Muzaffar's approval of [#43](https://github.com/Muzaffar-codes07/kal-school-hai/pull/43) |
| Drafts for S18 and S20 ([#18](https://github.com/Muzaffar-codes07/kal-school-hai/issues/18), closed) | [#2](https://github.com/Muzaffar-codes07/kal-school-hai/pull/2) |
| S20 published on the live API ([#19](https://github.com/Muzaffar-codes07/kal-school-hai/issues/19)) | Published by Muzaffar ([run](https://github.com/Muzaffar-codes07/kal-school-hai/issues/14#issuecomment-7847130572)), certified by Vedanshu ([comment](https://github.com/Muzaffar-codes07/kal-school-hai/issues/14#issuecomment-7847371219)). Shivam has not checked AWS |
| A wrong field corrected before publishing ([#19](https://github.com/Muzaffar-codes07/kal-school-hai/issues/19)) | Local test `test_a_wrong_field_is_corrected_before_it_is_published`, in [#49](https://github.com/Muzaffar-codes07/kal-school-hai/pull/49). Muzaffar [repeated it](https://github.com/Muzaffar-codes07/kal-school-hai/issues/19#issuecomment-7859443786) against the real API code |
| A failed or wrong reading changes nothing published ([#20](https://github.com/Muzaffar-codes07/kal-school-hai/issues/20)) | Local test `test_a_failed_or_wrong_reading_changes_nothing_that_is_published`, in [#49](https://github.com/Muzaffar-codes07/kal-school-hai/pull/49). **Bedrock itself is skipped**, as Shivam decided on 18 December. Nothing was started |
| Source links on the live page ([#21](https://github.com/Muzaffar-codes07/kal-school-hai/issues/21)) | Tuhin [opened all six](https://github.com/Muzaffar-codes07/kal-school-hai/issues/21#issuecomment-7849954665). Each leads to the 20 January notice |
| Safer errors in the review client | [#49](https://github.com/Muzaffar-codes07/kal-school-hai/pull/49), merged and approved by Vedanshu |
| MIT License added, as the team decided ([#22](https://github.com/Muzaffar-codes07/kal-school-hai/issues/22)) | [LICENSE](../LICENSE), in [#49](https://github.com/Muzaffar-codes07/kal-school-hai/pull/49) |
| Write-up drafted ([#21](https://github.com/Muzaffar-codes07/kal-school-hai/issues/21)), credits drafted ([#22](https://github.com/Muzaffar-codes07/kal-school-hai/issues/22)) | [WRITEUP.md](WRITEUP.md), [CREDITS.md](CREDITS.md) |

**Pending**

| What | Owner | Then |
|---|---|---|
| Full name, credit line, MIT and the copyright line, and any AI tool used for the video, voice, music or images ([#22](https://github.com/Muzaffar-codes07/kal-school-hai/issues/22)) | Tuhin | Shivam updates [CREDITS.md](CREDITS.md) |
| Full name ([#22](https://github.com/Muzaffar-codes07/kal-school-hai/issues/22)) | Vedanshu | The same |
| The copyright line ([#22](https://github.com/Muzaffar-codes07/kal-school-hai/issues/22)) | Muzaffar | The same |
| Any other AI tool, including chat assistants ([#22](https://github.com/Muzaffar-codes07/kal-school-hai/issues/22)) | Tuhin, Vedanshu, Muzaffar | Shivam adds it to [CREDITS.md](CREDITS.md) and the README |
| Result of the reader test ([#26](https://github.com/Muzaffar-codes07/kal-school-hai/issues/26)) | Tuhin | Shivam adds it to the write-up |
| The final text | Shivam, after the answers above | Vedanshu checks it ([#15](https://github.com/Muzaffar-codes07/kal-school-hai/issues/15)) and submits ([#16](https://github.com/Muzaffar-codes07/kal-school-hai/issues/16)) |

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

**What the checks can't see.** The tool refuses a value that contradicts its sentence, and the API refuses a class outside
its own list. But if a class is missing where the circular names none, as for the buses, neither notices. The tool
only warns, so the reviewer has to check these classes by hand.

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
- Checked on 18 December against the merged API (#38), in memory: the plan and evidence replies
  contain neither `from` nor `through`, and `pickupTime` is `null`.

## For everyone: who vouches for what

Five different things are recorded. They are easy to mix up in the demo, so please keep them apart:

| What | Who or what sets it | Where it is |
|---|---|---|
| **Fact review:** this fact matches the PDF | Shivam, with a note for each team interpretation | `review` of each fact in `examples/*.json`. The API never sees it |
| **Publisher:** the AWS identity that sent the request | AWS sign-in, checked by the API. For S18 and S20 this is Muzaffar's | `reviewer` in the saved revision |
| **Clauses vouched for** | The review client, from the facts marked reviewed | `review.clauses` in the saved revision |
| **Draft version** they belong to | The API, when the draft is submitted | `review.draftVersion` in the saved revision |
| **Time of publication** | The store's clock, never the client's | `review.at` in the saved revision |

- The saved revision calls the publisher `reviewer`. **It doesn't name Shivam**, and Shivam isn't the
  authenticated AWS publisher. To show who checked the facts, show `examples/*.json`.
- The record shows who vouched for which clauses. It can't prove that a person read the PDF.
- A family never receives any of this: the plan and evidence replies leave it out.
- Both notices are live since 18 December 2026: S18 as revision 1 with two clauses, S20 as revision 2 with five. Muzaffar
  published them with this client and Vedanshu confirmed the result ([#14](https://github.com/Muzaffar-codes07/kal-school-hai/issues/14)).

## Publishing S18 and S20

Done on the live site on 18 December 2026, from Muzaffar's AWS sign-in. These are the steps if it has to be done again.
**Tell the group before anyone publishes, resets or deploys there.** Use `examples/` from `main`, so the reviewed
records are the ones that get published.

1. `submit`, then `status`: check the draft, its version and the `preview` the API returns.
2. `publish`: it stops unless the API holds exactly the reviewed content, and then sends
   `reviewedClauses` for that version: two clauses for S18, five for S20.
3. If no reply arrives, run `status`. `PUBLISHED` means it went through. `NEEDS_REVIEW` means you can run
   `publish` again.

| Reply | Meaning | What to do |
|---|---|---|
| 403 `REVIEWER_REQUIRED` | The AWS sign-in isn't in `ReviewerArns` | Ask D. Don't work around it |
| 409 `STALE_DRAFT` | A newer draft exists, or this one is published | `status`, review what changed, `submit` again |
| 409 `STALE_REVISION` | Another notice was published first | `status`, check the new `preview`, then `publish` again |
| 409 `KEY_REUSED` | This draft was published with a different request | `status`. Nothing was changed |
| 422 `REVIEW_INCOMPLETE` | The clauses aren't exactly those of the draft | Nothing was published. Finish the review |
| 422 `INVALID_NOTICE` | A field of the draft isn't what the API has for this notice, for example a wrong class | Nothing was saved. Correct the fact, then `submit` again |
| 422 `INVALID_COMMAND` | Client and API disagree on the format | Nothing was published. Tell A and B |
| 500 `INTERNAL_ERROR` | Unexpected error | `status` first, then D checks the log |
| 503 `STORE_UNAVAILABLE` | Storage didn't answer, after three tries | Run the same command again |
| 404 `SCHOOL_NOT_FOUND` | The table has no record of the school yet | Ask D to set it up |
| `(no known error code)` | The reply has no code from the contract. It usually comes from the gateway | Follow the `next:` line, then ask D |
| `the AWS login stopped working during a retry` | An earlier try was sent, so it may have been published | Log in again, then `status` |
| `the request could not be built` | Usually a damaged AWS login. That request wasn't sent | Log in again |
| `has no valid …` or `must return …` | A success reply with an agreed field missing or an unknown value. The client doesn't count it as a success | `status`, to see what was saved. Then tell A and D |
| `warning: … fields we don't know` | It worked, but the reply had more than the contract names. The extra part isn't shown | Tell A |

## Role A: decisions and API

Both points I asked about are settled by [`contracts/v1.md`](../contracts/v1.md): the field names of `GET /notices/{id}`, and the
reviewer's identity, which comes only from the AWS sign-in.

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

- `infra/seed.mjs` marks the sample clauses `approved: true` with reviewer `seed-script`, and saves no
  `review`. That is fine for a test table. The live site no longer uses it: both notices there were published
  through review (#14).
- The client signs with AWS SigV4 for `execute-api`, following `infra/template.yaml`. D published S18 and S20
  with the version from #46. B needs no AWS login.
- The client has changed since then: which parts of a reply it shows, the check of success replies, and a retry for a
  503 whose body is broken. If the API gets a new notice, topic or value, add it to `src/ingest/ingest/api_output.py`.
  On 19 December Muzaffar ran only reads with it against the live API. `submit` and `publish` have not run there with
  this version. The requests and their signatures are the same.
- Suggested, your decision: a CI job that runs `uv run pytest` in `src/ingest`. The current check runs
  the Node tests only.
