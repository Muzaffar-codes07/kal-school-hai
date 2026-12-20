# Winter notices from other schools

Owner: B. First batch from the 20 December handoff: Noida, Kargil, New Shimla and Jaipur, plus the Delhi
orders needed for #65. Test data only. Nothing here is published, and nothing here is live guidance.

| File | What it holds |
|---|---|
| `sources.csv` | Seven originals: who issued them, where and when they were fetched, SHA-256, what the handoff had wrong, and the dates and area we accept them for |
| `clauses.csv` | One instruction per row. Printed quote, our interpretation and what is unknown are separate columns |
| `campuses.csv` | The schools in the scenarios. Four are made up |
| `scenarios.csv` | Fictional children. `DEV` is the original set of 26. `PROBE` was added for Vedanshu's review |
| `expected.json` | The whole answer expected for each scenario, and the one line each instruction must produce, with its classes |
| `known-gaps.json` | Differences we accept for now, each with an owner. One that no longer happens fails the replay |
| `results.csv` | What the code answered. Written by `replay.mjs`, never by hand. It proves nothing by itself |
| `feed.test.mjs` | What parents see when the order feed is late, down, withdrawn or replaced |
| `coverage.csv` | Which scenarios and checks cover each instruction. Generated |
| `second-review.csv` | Every scenario with its quotes and the answer we expect, and empty columns for an independent reader. Generated until someone fills it in |
| `API_PROPOSAL.md`, `api-proposal.patch` | Four proposed fixes for #100, with tests, and what is still open |
| `mapping.csv` | Each of the 42 family instructions against the v2 API: what it fits, what is missing, a proposed shape and the risk |
| `wording.csv` | What to say to a parent, in English and Hindi, and what never to say |

These columns are for review. They are not an API contract; A decides that.

**Who checked what.** Claude Code read each original and filled in the rows. `CHECKED_AGAINST_ORIGINAL` means
that and nothing more. Shivam has not confirmed them yet, `second_reviewer` is `PENDING` for Vedanshu, and the
Hindi still needs a native speaker.

## Run it

The winter contract is in #100, so until that merges, pass a checkout that has it. It runs in memory: no AWS, no network.

```sh
node review/winter/replay.mjs <checkout of a/evidence-plans>
KSH_V2_CHECKOUT=<checkout of a/evidence-plans> node --test review/winter/replay.test.mjs review/winter/feed.test.mjs
```

The second command also breaks the data on purpose, for example a 40-minute bus delay instead of 70, and checks
that the replay fails. CI runs it against a pinned commit of #100.

To check the quotes against the originals, which are not in git, put them in one folder as `<source_id>.pdf`:

```sh
cd src/ingest && KSH_WINTER_ORIGINALS=<folder> uv run pytest tests/test_winter_handoff.py
```

## Result on `9bd7e50` (#100), 20 December 2026

| | Cases | Right action | Right to withhold | Wrong confident | Whole answer as expected |
|---|---|---|---|---|---|
| `DEV` | 26 | 11 | 15 | 0 | 26, two of them with a known gap |
| `PROBE` | 24 | 4 | 20 | 0 | 24, three of them with a known gap |

"Whole answer" means every time, direction, class, order, date and citation, and what the phone shows. Nothing may
be extra. These are development cases written by the same person who read the notices, **not a blind test**.

The four facts that went missing on `c06fc72` are back: the New Shimla hostel return and the winter uniform in three
Jaipur cases. 40 of the 42 family instructions now reach a parent. 11 fit fully and 29 in part.

**Known gaps**

| Gap | Where | Effect |
|---|---|---|
| Old campus hours stay after a correction moves the class online | GRD-1, GRD-2 | The parent could still see "drop off at 09:00", marked as a rule |
| No open end date | PRB-OPEN-ORDER, and RJ1, S14, D56 | We send a reviewed limit. An order shows it as if it were printed, and the day after it the order is gone |
| "To be announced" lasts one day | PRB-TBA-18 | From 18 January the answer is "day not covered" |
| A press release can't be told from a signed order | PRB-KAR-TYPE | The parent sees a district order |
| Bus change with no time | RJ1-07 | Not sent. The parent isn't told that bus times moved |
| "The break does not apply to X and XII" | LDK1-02 | Not said by itself. X and XII are left out of the break and told to check the remedial timetable |

Siblings asked about in one request get the same answers as when asked alone (23 children). Later notices that
change one class, or only the morning bus, leave everything else as it was.

**For the second reader.** Read the quotes in `second-review.csv` before our answer, and write down where you
disagree. Claude Code wrote the rows, the adapter and the expected answers, so they can share one mistake.

**One expected answer changed on review.** KAR-1a was `NO_CLASS`. It is now `CHECK_SCHOOL` with the district's
`NO_CLASS` shown beside it, because the school itself has said nothing.

**Dates we chose, not printed.** They are in `sources.csv` with the reason. The one to check is Jaipur: the circular
number says 23-24, and we end that session on 31 March 2024.

## Still open

- Two more schools for a blind test, after the parser is frozen. Someone other than B writes the expected answers.
- The other 26 leads in the handoff register were looked for on 20 December. 16 were retrieved and read: 6 wait for
  a second review and 10 still have open questions. 3 are news reports with no order found, and 7 can't be opened.
  None of them is used here.
- Kargil: the Kendriya Vidyalaya calendar gives its Kargil schools 10 December to 28 January, not 10 March. The
  press release says "all" schools. Which one holds for those schools isn't settled.
