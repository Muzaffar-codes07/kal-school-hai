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
| `mappings.test.mjs` | The bus line (RJ1-07) and the break exception (LDK1-02), and what they must never turn into |
| `HUMAN_REVIEW.md` | What was checked against each original, and the list a person still has to confirm |
| `feed.test.mjs` | What parents see when the order feed is late, down, withdrawn or replaced |
| `replacements.csv` | Orders that may replace an older one, with what speaks for and against it. None is linked until a person confirms it |
| `coverage.csv` | Which scenarios and checks cover each instruction. Generated |
| `second-review.csv` | Every scenario with its quotes and the answer we expect, and empty columns for an independent reader. Generated until someone fills it in |
| `API_PROPOSAL.md` | What was agreed with Vedanshu for #100 and #117, and what is still open |
| `mapping.csv` | Each of the 42 family instructions against the v2 API: what it fits, what is missing, a proposed shape and the risk |
| `wording.csv` | What to say to a parent, in English and Hindi, and what never to say |

These columns are for review. They are not an API contract; A decides that.

**Who checked what.** Claude Code read each original and filled in the rows. `CHECKED_AGAINST_ORIGINAL` means
that and nothing more. No person has confirmed them yet: `second_reviewer` is `PENDING` on every row, and the
Hindi still needs a native speaker. `HUMAN_REVIEW.md` has the list.

## Run it

The winter contract is in `main` since #117. This branch doesn't have it yet, so pass a checkout that does. Without
one these tests are skipped, not passed. It runs in memory: no AWS, no network.

```sh
node review/winter/replay.mjs <checkout of b7b37c2>
KSH_V2_CHECKOUT=<checkout of b7b37c2> node --test review/winter/*.test.mjs
```

The second command also breaks the data on purpose, for example a 40-minute bus delay instead of 70, and checks
that the replay fails. CI runs it against a pinned commit of #117.

To check the quotes against the originals, which are not in git, put them in one folder as `<source_id>.pdf`:

```sh
cd src/ingest && KSH_WINTER_ORIGINALS=<folder> uv run pytest tests/test_winter_handoff.py
```

## Result on `b7b37c2` (#117), 20 December 2026

| | Cases | Right action | Right to withhold | Wrong confident | Whole answer as expected |
|---|---|---|---|---|---|
| `DEV` | 26 | 11 | 15 | 0 | 26 |
| `PROBE` | 24 | 4 | 20 | 0 | 24 |

"Whole answer" means every time, direction, class, order, date and citation, and what the phone shows. Nothing may
be extra. These are development cases. Claude Code read the notices and
wrote the expected answers, so this is **not a blind test**.

All 42 family instructions reach a parent: 18 fit fully and 24 in part. It was 40 until #117 added the last two:

- **RJ1-07**, "The School buses shall ply on their routes accordingly". The parent reads that buses follow the new
  hours and that stop times are unknown. No time, delay, route or trip is added, and it doesn't show that there is
  school or that a child uses a bus. **It is held back where the circular prints no hours:** XI, XII, and Pre Primary on
  Saturday get no bus line, only "check with school". The 8:25 drop-off (RJ1-09) and the 8:30 gate (RJ1-10) are held back in
  the same cases, as a precaution: we don't say the gate works differently for them. The winter uniform (RJ1-08) is not
  held back: it says "students", and is shown as "if attending campus". No day is printed for any of the four: Monday to
  Saturday is our reading. The matrix is in `HUMAN_REVIEW.md`.
- **LDK1-02**, "this shall not apply to Class 10th and 12th students". It is sent beside LDK1-03 and doesn't replace it:
  X and XII are told that the break leaves them out, and to check the timetable. By itself it gives "check with school".
  If another order puts Class X on vacation, travel is hidden and the family is told to check both sources.

**Still not carried**

| Gap | Where | Effect |
|---|---|---|
| Bus times | RJ1-07 | None are printed. The parent is told to expect a change, not when |
| Bus for a class or day with no printed hours | RJ1-07 | Not known, so nothing is said about a bus. The answer is "check with school" |
| No end date on a school notice | RJ1, S14, B092-16 | We send a limit we chose, which a person still has to confirm. After it the answer is "day not covered" |

Three more faults found here are fixed in `77ae90e`: an order feed that couldn't be read looked like an uncovered
day, an ended replacement brought the old order back, and a longer break left the old hostel return date on the
phone. `feed.test.mjs` and `replay.test.mjs` now hold the new behaviour.

`cd2a2af` also separates "checked, no orders" from "couldn't check". The adapter therefore sends the time of the last
check for each office. No case, quote or expected answer changed.

Siblings asked about in one request get the same answers as when asked alone (23 children). Later notices that
change one class, or only the morning bus, leave everything else as it was.

**For the second reader.** Read the quotes in `second-review.csv` before our answer, and write down where you
disagree. Claude Code wrote the rows, the adapter and the expected answers, so they can share one mistake.

**Covered isn't the same as confirmed.** 42 of 42 means each registered instruction reaches some parent, with the right
classes. It doesn't mean it applies to every class, or that a person has confirmed it. RJ1-07, 09 and 10 reach I to X from Monday to
Saturday and Pre Primary from Monday to Friday. The API gets each in two parts, for example `RJ1-07_1` and `RJ1-07_2`, because
one fact holds one set of days.

**Our own check missed this.** The first version sent RJ1-07 to every class, and the expected answers had the same mistake, so
the replay passed. The API side found it. The classes in `mappings.test.mjs` are now read off the circular, not off the register.

**One expected answer changed on review.** KAR-1a was `NO_CLASS`. It is now `CHECK_SCHOOL` with the district's
`NO_CLASS` shown beside it, because the school itself has said nothing.

**Dates we chose, not printed.** They are in `sources.csv` with the reason, and only for school notices. An order has
its printed end or none. Two to check:

- Jaipur: the circular number says 23-24, and we end that session on 31 March 2024.
- Noida: "to be announced" from 17 January is kept to 18 January 2024. It isn't a reopening date.

## Still open

- Two more schools for a blind test, after the parser is frozen. Someone other than B writes the expected answers.
- The other 26 leads in the handoff register were looked for on 20 December. 16 were retrieved and read: 6 wait for
  a second review and 10 still have open questions. 3 are news reports with no order found, and 7 can't be opened.
  None of them is used here.
- Kargil: the Kendriya Vidyalaya calendar gives its Kargil schools 10 December to 28 January, not 10 March. The
  press release says "all" schools. Which one holds for those schools isn't settled.
