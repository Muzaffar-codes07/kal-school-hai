# Winter notices from other schools

Owner: B. First batch from the 20 December handoff: Noida, Kargil, New Shimla and Jaipur, plus the Delhi
orders needed for #65. Test data only. Nothing here is published, and nothing here is live guidance.

| File | What it holds |
|---|---|
| `sources.csv` | Seven originals: who issued them, where and when they were fetched, SHA-256, and what the handoff had wrong |
| `clauses.csv` | One instruction per row. Printed quote, our interpretation and what is unknown are separate columns |
| `scenarios.csv` | Fictional children and the answer expected from the notice, written before the code was run. One was corrected later, see below |
| `results.csv` | What the code answered. Written by `replay.mjs`, never by hand |
| `mapping.csv` | Each of the 41 family instructions against the v2 API: the field it fits today, what is missing, a proposed shape and the risk |
| `wording.csv` | What to say to a parent, in English and Hindi, and what never to say |

These columns are for review. They are not an API contract; A decides that. Every shape in `mapping.csv` is
`PROPOSED_NOT_AGREED`.

**Who checked what.** Claude Code read each original and filled in the rows. `CHECKED_AGAINST_ORIGINAL` means
that and nothing more. Shivam has not confirmed them yet, `second_reviewer` is `PENDING` for Vedanshu, and the
Hindi still needs a native speaker.

## Run it

The campus API is in #100, so until that merges, pass a checkout that has it. It runs in memory: no AWS, no network.

```sh
node review/winter/replay.mjs <checkout of a/evidence-plans> --write
```

To check the quotes against the originals, which are not in git, put them in one folder as `<source_id>.pdf`:

```sh
cd src/ingest && KSH_WINTER_ORIGINALS=<folder> uv run pytest tests/test_winter_handoff.py
```

## Result on `c06fc720` (#100), 20 December 2026

26 cases: 11 correct actions, 14 correctly withheld, 1 unsupported, **0 wrong confident answers**. In 4 of
them a printed fact is missing: SHI-1a, JAI-1, JAI-2 and JAI-3. This is a development set, not a blind test.

The first run counted 3. JAI-3 was wrong in our own list: the uniform line names no class, so it covers Pre
Primary too, and the expected answer had left it out. No other expectation changed after the first run.

The 4 are only what a case can show. Of the 41 clauses meant for families, **13 have no field in the v2 API at
all**, for example the remedial classes, the private drop-off times and "to be announced later". Another 18
fit only in part: no end date, weekdays, "requested" or order type. 10 fit fully. See `mapping.csv`.

| Gap | Case | What happens |
|---|---|---|
| A district break can't reach a parent on its own | KAR-1a | With no school notice, the plan says the day isn't covered and the order isn't shown |
| No field for boarders | SHI-1a | The hostel return on 13 February can't be stored, so nothing is said |
| A uniform rule needs a campus answer | JAI-1, JAI-2, JAI-3 | The circular gives hours but no proof of a working day. The answer is withheld, and the uniform goes with it |
| `REPORT` has no "request" | RJ1-09 | 08:25 is a request. The API stores it like a rule |
| An order can only say closed or open | DEL-1a | D1056 stops in-person classes and requires online ones. `CAMPUS_CLOSED` is the nearest value, and it says too much |

## Still open

- Two more schools for a blind test, after the parser is frozen. Someone other than B writes the expected answers.
- The other 26 leads in the handoff register were looked for on 20 December. 16 were retrieved and read: 6 wait for
  a second review and 10 still have open questions. 3 are news reports with no order found, and 7 can't be opened.
  None of them is used here.
- Kargil: the Kendriya Vidyalaya calendar gives its Kargil schools 10 December to 28 January, not 10 March. The
  press release says "all" schools. Which one holds for those schools isn't settled.
